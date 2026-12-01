import { createHash } from 'node:crypto';
import { Injectable, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  profileDraftSchema,
  type ProfileDraft,
} from '../ai/schemas/profile-draft.schema.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobsService } from '../jobs/jobs.service.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import { ProfileService } from '../profile/profile.service.js';
import type { ProfileView } from '../profile/profile.view.js';
import { StoragePort } from '../storage/storage.port.js';
import {
  ProfileMergeService,
  type MergeDecision,
  type MergePlanItem,
  type MergeResult,
} from './profile-merge.service.js';
import { ResumeUpload, type UploadStatus } from './resume-upload.entity.js';
import { TextExtractor } from './text-extractor.js';

export interface UploadView {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: UploadStatus;
  errorCode: string | null;
  draft: ProfileDraft | null;
  mergePlan: MergePlanItem[] | null;
  createdAt: Date;
  parsedAt: Date | null;
  mergedAt: Date | null;
}

export interface UploadAccepted {
  jobId: string;
  subjectId: string;
}

/** Keeps a safe display name: no paths, no control characters. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'resume';
  const clean = base
    .replace(/[^\w.\- ()]+/g, '_')
    .replace(/_+/g, '_')
    .trim()
    .slice(0, 200);
  return clean || 'resume';
}

@Injectable()
export class UploadsService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(ResumeUpload)
    private readonly uploads: Repository<ResumeUpload>,
    private readonly extractor: TextExtractor,
    private readonly storage: StoragePort,
    private readonly jobs: JobsService,
    private readonly profiles: ProfileService,
    private readonly profileRepository: ProfileRepository,
    private readonly merge: ProfileMergeService,
  ) {}

  /** Validates and extracts synchronously (bad files save nothing), stores the original, then queues AI parsing. */
  async create(
    userId: string,
    file: { buffer: Buffer; originalname: string },
  ): Promise<UploadAccepted> {
    const { mimeType, text } = await this.extractor.extract(file.buffer);
    const stored = await this.storage.put(file.buffer, {
      contentType: mimeType,
    });
    let upload: ResumeUpload;
    try {
      upload = await this.uploads.save(
        this.uploads.create({
          userId,
          originalFilename: sanitizeFilename(file.originalname),
          mimeType,
          sizeBytes: file.buffer.length,
          sha256: createHash('sha256').update(file.buffer).digest('hex'),
          storageKey: stored.key,
          status: 'parsing',
          extractedText: text,
        }),
      );
    } catch (error) {
      await this.storage.delete(stored.key);
      throw error;
    }
    try {
      const job = await this.jobs.enqueue(userId, 'parse_upload', {
        subjectId: upload.id,
      });
      return { jobId: job.id, subjectId: upload.id };
    } catch (error) {
      // Quota exceeded: keep nothing half-done.
      await this.uploads.delete({ id: upload.id });
      await this.storage.delete(stored.key);
      throw error;
    }
  }

  async list(userId: string): Promise<UploadView[]> {
    const rows = await this.uploads.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
    return rows.map((u) => this.toView(u, null, false));
  }

  async get(userId: string, id: string): Promise<UploadView> {
    const upload = await this.findOwned(userId, id);
    const plan =
      upload.status === 'parsed' && upload.draft
        ? this.merge.plan(
            upload.draft,
            await this.profileRepository.loadAggregate(userId),
          )
        : null;
    return this.toView(upload, plan, true);
  }

  async confirm(
    userId: string,
    id: string,
    draftInput: unknown,
    decisions: MergeDecision[],
  ): Promise<{ profile: ProfileView; result: MergeResult }> {
    const upload = await this.findOwned(userId, id);
    if (upload.status !== 'parsed')
      throw new ApiException(
        409,
        'INVALID_STATE',
        `This upload is ${upload.status}, not ready to import`,
      );
    const parsed = profileDraftSchema.safeParse(draftInput);
    if (!parsed.success) {
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'The reviewed draft is invalid',
        parsed.error.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
      );
    }
    let result: MergeResult = {
      added: 0,
      replaced: 0,
      bulletsMerged: 0,
      skipped: 0,
    };
    const profile = await this.profiles.write(
      userId,
      undefined,
      async (manager) => {
        const aggregate = await this.profileRepository.loadAggregate(
          userId,
          manager,
        );
        result = await this.merge.apply(
          manager,
          aggregate,
          parsed.data,
          decisions,
        );
        const updated = await manager.update(
          ResumeUpload,
          { id: upload.id, userId, status: 'parsed' },
          { status: 'merged', mergedAt: new Date(), draft: parsed.data },
        );
        if (!updated.affected)
          throw new ApiException(
            409,
            'INVALID_STATE',
            'This upload was already imported',
          );
      },
    );
    return { profile, result };
  }

  async discard(userId: string, id: string): Promise<void> {
    const upload = await this.findOwned(userId, id);
    if (upload.status === 'merged')
      throw new ApiException(
        409,
        'INVALID_STATE',
        'This upload was already imported',
      );
    await this.uploads.update(
      { id: upload.id, userId },
      { status: 'discarded' },
    );
  }

  async reparse(userId: string, id: string): Promise<UploadAccepted> {
    const upload = await this.findOwned(userId, id);
    if (upload.status === 'parsing')
      throw new ApiException(
        409,
        'INVALID_STATE',
        'This upload is already being parsed',
      );
    if (upload.status === 'merged')
      throw new ApiException(
        409,
        'INVALID_STATE',
        'This upload was already imported',
      );
    // Status first: a fast-failing job must not be overwritten by a late "parsing" update.
    const previous = {
      status: upload.status,
      errorCode: upload.errorCode,
      draft: upload.draft,
    };
    await this.uploads.update(
      { id: upload.id, userId },
      { status: 'parsing', errorCode: null, draft: null },
    );
    try {
      const job = await this.jobs.enqueue(userId, 'parse_upload', {
        subjectId: upload.id,
      });
      return { jobId: job.id, subjectId: upload.id };
    } catch (error) {
      await this.uploads.update({ id: upload.id, userId }, previous);
      throw error;
    }
  }

  /** After a restart no parse job is running: uploads stuck in "parsing" become retryable failures. */
  async onApplicationBootstrap(): Promise<void> {
    await this.uploads.update(
      { status: 'parsing' },
      { status: 'failed', errorCode: 'INTERRUPTED' },
    );
  }

  async file(
    userId: string,
    id: string,
  ): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
    const upload = await this.findOwned(userId, id);
    return {
      buffer: await this.storage.get(upload.storageKey),
      filename: upload.originalFilename,
      mimeType: upload.mimeType,
    };
  }

  async remove(userId: string, id: string): Promise<void> {
    const upload = await this.findOwned(userId, id);
    await this.uploads.delete({ id: upload.id, userId });
    await this.storage.delete(upload.storageKey);
  }

  private async findOwned(userId: string, id: string): Promise<ResumeUpload> {
    const upload = await this.uploads.findOneBy({ id, userId });
    if (!upload) throw new NotFoundException('Upload not found');
    return upload;
  }

  private toView(
    u: ResumeUpload,
    plan: MergePlanItem[] | null,
    withDraft: boolean,
  ): UploadView {
    return {
      id: u.id,
      originalFilename: u.originalFilename,
      mimeType: u.mimeType,
      sizeBytes: u.sizeBytes,
      status: u.status,
      errorCode: u.errorCode,
      draft: withDraft ? u.draft : null,
      mergePlan: plan,
      createdAt: u.createdAt,
      parsedAt: u.parsedAt,
      mergedAt: u.mergedAt,
    };
  }
}
