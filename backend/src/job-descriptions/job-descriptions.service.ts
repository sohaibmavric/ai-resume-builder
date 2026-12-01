import { createHash } from 'node:crypto';
import { Injectable, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, type Repository } from 'typeorm';
import type { JdAnalysis } from '../ai/schemas/jd-analysis.schema.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { JobsService } from '../jobs/jobs.service.js';
import {
  MatchScoreService,
  type KeywordReport,
} from '../matching/match-score.service.js';
import { normalizeText } from '../matching/normalizer.js';
import { profileCorpus } from '../matching/profile-text.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import {
  JobDescription,
  type AnalysisStatus,
} from './job-description.entity.js';

export interface CreateJdInput {
  text: string;
  title?: string | null;
  company?: string | null;
  url?: string | null;
}

export interface JobDescriptionSummary {
  id: string;
  title: string | null;
  company: string | null;
  url: string | null;
  analysisStatus: AnalysisStatus;
  roleTitle: string | null;
  matchScore: number | null;
  createdAt: Date;
}

export interface JobDescriptionView extends JobDescriptionSummary {
  text: string;
  analysis: JdAnalysis | null;
  analysisError: string | null;
  match: KeywordReport | null;
  warnings: string[];
}

export type CreateJdResult =
  | { created: true; jobId: string; subjectId: string }
  | { created: false; jd: JobDescriptionView };

const PG_UNIQUE_VIOLATION = '23505';

function textHash(text: string): string {
  return createHash('sha256').update(normalizeText(text)).digest('hex');
}

function warningsFor(jd: JobDescription): string[] {
  const words = jd.rawText.split(/\s+/).filter(Boolean).length;
  const warnings: string[] = [];
  if (words < 50)
    warnings.push(
      'This job description is very short; keyword analysis may be limited.',
    );
  if (jd.analysis && jd.analysis.keywords.length < 5)
    warnings.push('Few keywords were found. Is this the full job description?');
  return warnings;
}

@Injectable()
export class JobDescriptionsService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(JobDescription)
    private readonly jds: Repository<JobDescription>,
    private readonly jobs: JobsService,
    private readonly profiles: ProfileRepository,
    private readonly matcher: MatchScoreService,
  ) {}

  /** Saves the JD and queues analysis; the same text pasted twice returns the existing JD (FR-020, edge case). */
  async create(userId: string, input: CreateJdInput): Promise<CreateJdResult> {
    const hash = textHash(input.text);
    const existing = await this.jds.findOneBy({ userId, textHash: hash });
    if (existing)
      return { created: false, jd: await this.view(userId, existing) };

    let jd: JobDescription;
    try {
      jd = await this.jds.save(
        this.jds.create({
          userId,
          rawText: input.text.trim(),
          textHash: hash,
          title: input.title?.trim() || null,
          company: input.company?.trim() || null,
          url: input.url?.trim() || null,
          analysisStatus: 'running',
        }),
      );
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
      ) {
        const raced = await this.jds.findOneByOrFail({
          userId,
          textHash: hash,
        });
        return { created: false, jd: await this.view(userId, raced) };
      }
      throw error;
    }
    try {
      const job = await this.jobs.enqueue(userId, 'analyze_jd', {
        subjectId: jd.id,
      });
      return { created: true, jobId: job.id, subjectId: jd.id };
    } catch (error) {
      await this.jds.delete({ id: jd.id });
      throw error;
    }
  }

  async list(userId: string): Promise<JobDescriptionSummary[]> {
    const [rows, aggregate] = await Promise.all([
      this.jds.find({
        where: { userId },
        order: { createdAt: 'DESC' },
        take: 100,
      }),
      this.profiles.loadAggregate(userId),
    ]);
    const corpus = profileCorpus(aggregate);
    return rows.map((jd) => ({
      ...this.summary(jd),
      matchScore: jd.analysis
        ? this.matcher.score(jd.analysis, corpus).score
        : null,
    }));
  }

  async get(userId: string, id: string): Promise<JobDescriptionView> {
    return this.view(userId, await this.findOwned(userId, id));
  }

  /** For other modules (tailoring): the owned JD entity. */
  async findOwned(userId: string, id: string): Promise<JobDescription> {
    const jd = await this.jds.findOneBy({ id, userId });
    if (!jd) throw new NotFoundException('Job description not found');
    return jd;
  }

  async reanalyze(
    userId: string,
    id: string,
  ): Promise<{ jobId: string; subjectId: string }> {
    const jd = await this.findOwned(userId, id);
    if (jd.analysisStatus === 'running')
      throw new ApiException(
        409,
        'INVALID_STATE',
        'Analysis is already running',
      );
    // Status first: a fast-failing job must not be overwritten by a late "running" update.
    const previous = {
      analysisStatus: jd.analysisStatus,
      analysisError: jd.analysisError,
    };
    await this.jds.update(
      { id: jd.id, userId },
      { analysisStatus: 'running', analysisError: null },
    );
    try {
      const job = await this.jobs.enqueue(userId, 'analyze_jd', {
        subjectId: jd.id,
      });
      return { jobId: job.id, subjectId: jd.id };
    } catch (error) {
      await this.jds.update({ id: jd.id, userId }, previous);
      throw error;
    }
  }

  /** After a restart no analysis job is running: JDs stuck in "running" become retryable failures. */
  async onApplicationBootstrap(): Promise<void> {
    await this.jds.update(
      { analysisStatus: 'running' },
      { analysisStatus: 'failed', analysisError: 'INTERRUPTED' },
    );
  }

  /** A JD with tailored resumes is kept unless the caller explicitly cascades (data-model: ON DELETE RESTRICT). */
  async remove(userId: string, id: string, cascade = false): Promise<void> {
    const jd = await this.findOwned(userId, id);
    await this.jds.manager.transaction(async (manager) => {
      const [{ n }] = (await manager.query(
        'SELECT count(*)::int AS n FROM tailored_resumes WHERE job_description_id = $1 AND user_id = $2',
        [jd.id, userId],
      )) as Array<{ n: number }>;
      if (n > 0 && !cascade) {
        throw new ApiException(
          409,
          'JD_IN_USE',
          `${n} resume(s) were tailored to this job. Delete them too with ?cascade=true.`,
        );
      }
      if (n > 0)
        await manager.query(
          'DELETE FROM tailored_resumes WHERE job_description_id = $1 AND user_id = $2',
          [jd.id, userId],
        );
      await manager.delete(JobDescription, { id: jd.id, userId });
    });
  }

  private summary(jd: JobDescription): JobDescriptionSummary {
    return {
      id: jd.id,
      title: jd.title,
      company: jd.company,
      url: jd.url,
      analysisStatus: jd.analysisStatus,
      roleTitle: jd.analysis?.roleTitle ?? null,
      matchScore: null,
      createdAt: jd.createdAt,
    };
  }

  /** The match is computed live against the current profile, so it reflects profile edits immediately. */
  private async view(
    userId: string,
    jd: JobDescription,
  ): Promise<JobDescriptionView> {
    const match = jd.analysis
      ? this.matcher.score(
          jd.analysis,
          profileCorpus(await this.profiles.loadAggregate(userId)),
        )
      : null;
    return {
      ...this.summary(jd),
      matchScore: match?.score ?? null,
      text: jd.rawText,
      analysis: jd.analysis,
      analysisError: jd.analysisError,
      match,
      warnings: warningsFor(jd),
    };
  }
}
