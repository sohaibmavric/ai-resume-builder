import { resolveRecommendations } from './recommendations.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, type Repository } from 'typeorm';
import type { DesignSettings } from '../ai/schemas/resume-content.schema.js';
import type { TailorResult } from '../ai/tailoring/tailoring-pipeline.service.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobDescription } from '../job-descriptions/job-description.entity.js';
import { JobDescriptionsService } from '../job-descriptions/job-descriptions.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import { PdfRenderer, resumeFilename } from '../rendering/pdf/pdf-renderer.js';
import { TemplateRenderer } from '../rendering/template-renderer.js';
import {
  ResumeRevision,
  TailoredResume,
  type ApplicationStatus,
} from './entities.js';

export interface GenerateInput {
  jobDescriptionId: string;
  name?: string | null;
  targetPages: 1 | 2;
  summaryVariantId?: string | null;
  design?: Partial<DesignSettings>;
}

export interface ResumeSummary {
  id: string;
  name: string;
  jobDescription: { id: string; title: string | null; company: string | null };
  applicationStatus: ApplicationStatus;
  targetPages: number;
  templateId: string | null;
  scoreBefore: number | null;
  scoreAfter: number | null;
  /** Profile version the current revision was built from; compare with the live profile to spot stale resumes. */
  profileVersion: number | null;
  revisionCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RevisionView extends Omit<
  ResumeRevision,
  'tailoredResumeId'
> {}

export interface ResumeDetail extends ResumeSummary {
  revision: RevisionView | null;
}

@Injectable()
export class ResumesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TailoredResume)
    private readonly resumes: Repository<TailoredResume>,
    @InjectRepository(ResumeRevision)
    private readonly revisions: Repository<ResumeRevision>,
    private readonly jds: JobDescriptionsService,
    private readonly profiles: ProfileRepository,
    private readonly jobs: JobsService,
    private readonly renderer: TemplateRenderer,
    private readonly pdf: PdfRenderer,
  ) {}

  /** Validates preconditions synchronously (409s), then queues the AI pipeline. */
  async startGeneration(
    userId: string,
    input: GenerateInput,
  ): Promise<{ jobId: string; subjectId: string }> {
    const jd = await this.jds.findOwned(userId, input.jobDescriptionId);
    if (jd.analysisStatus !== 'done' || !jd.analysis) {
      throw new ApiException(
        409,
        'JD_NOT_READY',
        'The job description is still being analyzed (or analysis failed). Try again shortly.',
      );
    }
    const profile = await this.profiles.loadAggregate(userId);
    if (
      !profile.profile.fullName ||
      (!profile.experiences.length &&
        !profile.educations.length &&
        !profile.projects.length)
    ) {
      throw new ApiException(
        409,
        'PROFILE_INCOMPLETE',
        'Add your name and at least one experience, education or project to your profile first.',
      );
    }
    if (
      input.summaryVariantId &&
      !profile.summaries.some((s) => s.id === input.summaryVariantId)
    ) {
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'Unknown summary variant',
        [{ field: 'summaryVariantId', message: 'Not found' }],
      );
    }
    const job = await this.jobs.enqueue(userId, 'tailor_resume', {
      subjectId: jd.id,
      input: { ...input, jobDescriptionId: jd.id },
    });
    return { jobId: job.id, subjectId: jd.id };
  }

  /** Called by the job handler: stores the resume and its first immutable revision atomically. */
  async saveGenerated(
    userId: string,
    jd: JobDescription,
    input: GenerateInput,
    result: TailorResult,
  ): Promise<{ resumeId: string; revisionId: string }> {
    return this.dataSource.transaction(async (manager) => {
      const defaultName =
        [jd.company, jd.title ?? jd.analysis?.roleTitle]
          .filter(Boolean)
          .join(' – ') || 'Tailored resume';
      const resume = await manager.save(
        manager.create(TailoredResume, {
          userId,
          jobDescriptionId: jd.id,
          name: (input.name?.trim() || defaultName).slice(0, 160),
          targetPages: input.targetPages,
          applicationStatus: 'draft',
          revisionCount: 0,
        }),
      );
      const revision = await manager.save(
        manager.create(ResumeRevision, {
          tailoredResumeId: resume.id,
          revisionNumber: 1,
          source: 'ai_generate',
          content: result.content,
          design: result.design,
          scoreBefore: result.scoreBefore,
          scoreAfter: result.scoreAfter,
          keywordReport: result.keywordReport,
          atsReport: result.atsReport,
          guardrailReport: result.guardrailReport,
          profileVersion: result.profileVersion,
          pageCount: result.pageCount,
        }),
      );
      await manager.update(
        TailoredResume,
        { id: resume.id },
        { currentRevisionId: revision.id, revisionCount: 1 },
      );
      return { resumeId: resume.id, revisionId: revision.id };
    });
  }

  async list(
    userId: string,
    filters: { q?: string; status?: ApplicationStatus } = {},
  ): Promise<ResumeSummary[]> {
    const qb = this.resumes
      .createQueryBuilder('r')
      .innerJoin(JobDescription, 'jd', 'jd.id = r.job_description_id')
      .leftJoin(ResumeRevision, 'rev', 'rev.id = r.current_revision_id')
      .select([
        'r.id AS id',
        'r.name AS name',
        'r.application_status AS "applicationStatus"',
        'r.target_pages AS "targetPages"',
        'r.revision_count AS "revisionCount"',
        'r.created_at AS "createdAt"',
        'r.updated_at AS "updatedAt"',
        'jd.id AS "jdId"',
        'jd.title AS "jdTitle"',
        'jd.company AS "jdCompany"',
        `rev.design->>'templateId' AS "templateId"`,
        'rev.score_before AS "scoreBefore"',
        'rev.score_after AS "scoreAfter"',
        'rev.profile_version AS "profileVersion"',
      ])
      .where('r.user_id = :userId', { userId })
      .orderBy('r.updated_at', 'DESC')
      .limit(200);
    if (filters.status)
      qb.andWhere('r.application_status = :status', { status: filters.status });
    if (filters.q?.trim()) {
      const like = `%${filters.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('r.name ILIKE :like', { like })
            .orWhere('jd.title ILIKE :like', { like })
            .orWhere('jd.company ILIKE :like', { like }),
        ),
      );
    }
    const rows = await qb.getRawMany<Record<string, unknown>>();
    return rows.map((row) => ({
      id: row.id as string,
      name: row.name as string,
      jobDescription: {
        id: row.jdId as string,
        title: (row.jdTitle as string) ?? null,
        company: (row.jdCompany as string) ?? null,
      },
      applicationStatus: row.applicationStatus as ApplicationStatus,
      targetPages: Number(row.targetPages),
      templateId: (row.templateId as string) ?? null,
      scoreBefore: row.scoreBefore === null ? null : Number(row.scoreBefore),
      scoreAfter: row.scoreAfter === null ? null : Number(row.scoreAfter),
      profileVersion: row.profileVersion === null ? null : Number(row.profileVersion),
      revisionCount: Number(row.revisionCount),
      createdAt: row.createdAt as Date,
      updatedAt: row.updatedAt as Date,
    }));
  }

  async get(userId: string, id: string): Promise<ResumeDetail> {
    const resume = await this.findOwned(userId, id);
    const [jd, revision] = await Promise.all([
      this.jds.findOwned(userId, resume.jobDescriptionId),
      resume.currentRevisionId
        ? this.revisions.findOneBy({ id: resume.currentRevisionId })
        : null,
    ]);
    return this.detail(resume, jd, revision);
  }

  async update(
    userId: string,
    id: string,
    changes: { name?: string; applicationStatus?: ApplicationStatus },
  ): Promise<ResumeDetail> {
    const resume = await this.findOwned(userId, id);
    const patch = Object.fromEntries(
      Object.entries(changes).filter(([, v]) => v !== undefined),
    );
    if (Object.keys(patch).length)
      await this.resumes.update({ id: resume.id, userId }, patch);
    return this.get(userId, id);
  }

  /** An independent copy: same JD, current content as revision 1, status reset to draft (US5-3). */
  async duplicate(userId: string, id: string): Promise<ResumeDetail> {
    const resume = await this.findOwned(userId, id);
    const current = resume.currentRevisionId ? await this.revisions.findOneBy({ id: resume.currentRevisionId }) : null;
    if (!current) throw new NotFoundException('Resume has no revision');
    const copyId = await this.dataSource.transaction(async (manager) => {
      const copy = await manager.save(
        manager.create(TailoredResume, {
          userId,
          jobDescriptionId: resume.jobDescriptionId,
          name: `${resume.name} (copy)`.slice(0, 160),
          targetPages: resume.targetPages,
          applicationStatus: 'draft',
          revisionCount: 0,
        }),
      );
      const { id: _id, tailoredResumeId: _r, createdAt: _c, ...rest } = current;
      const revision = await manager.save(manager.create(ResumeRevision, { ...rest, tailoredResumeId: copy.id, revisionNumber: 1, source: 'duplicate' }));
      await manager.update(TailoredResume, { id: copy.id }, { currentRevisionId: revision.id, revisionCount: 1 });
      return copy.id;
    });
    return this.get(userId, copyId);
  }

  async remove(userId: string, id: string): Promise<void> {
    const resume = await this.findOwned(userId, id);
    await this.resumes.delete({ id: resume.id, userId });
  }

  /** Renders a stored revision (default: current) exactly as saved, independent of later profile edits (US5-4). */
  async pdfFor(
    userId: string,
    id: string,
    revisionId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const resume = await this.findOwned(userId, id);
    const revision = await this.revisions.findOneBy({
      id: revisionId ?? resume.currentRevisionId ?? '',
      tailoredResumeId: resume.id,
    });
    if (!revision) throw new NotFoundException('Revision not found');
    const jd = await this.jds.findOwned(userId, resume.jobDescriptionId);
    const role = jd.title ?? jd.analysis?.roleTitle ?? null;
    const name = revision.content.header.fullName;
    const title = [name, role, jd.company].filter(Boolean).join(' – ');
    const html = this.renderer.render(revision.content, revision.design, {
      title,
    });
    const { buffer } = await this.pdf.render(html, {
      title,
      author: name,
      subject: role ? `Resume for ${role}` : 'Resume',
      keywords: revision.keywordReport.matched.map((m) => m.term),
    });
    return { buffer, filename: resumeFilename(name, jd.company, role) };
  }

  private async findOwned(userId: string, id: string): Promise<TailoredResume> {
    const resume = await this.resumes.findOneBy({ id, userId });
    if (!resume) throw new NotFoundException('Resume not found');
    return resume;
  }

  private detail(
    resume: TailoredResume,
    jd: JobDescription,
    revision: ResumeRevision | null,
  ): ResumeDetail {
    const { tailoredResumeId: _t, ...rev } = revision ?? ({} as ResumeRevision);
    return {
      id: resume.id,
      name: resume.name,
      jobDescription: { id: jd.id, title: jd.title, company: jd.company },
      applicationStatus: resume.applicationStatus,
      targetPages: resume.targetPages,
      templateId: revision?.design.templateId ?? null,
      scoreBefore: revision?.scoreBefore ?? null,
      scoreAfter: revision?.scoreAfter ?? null,
      profileVersion: revision?.profileVersion ?? null,
      revisionCount: resume.revisionCount,
      createdAt: resume.createdAt,
      updatedAt: resume.updatedAt,
      revision: revision
        ? ({
            ...rev,
            atsReport: { ...revision.atsReport, recommendations: resolveRecommendations(revision.atsReport.recommendations) },
          } as RevisionView)
        : null,
    };
  }
}
