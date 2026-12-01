import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, type Repository } from 'typeorm';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { GenerationJob, type JobType } from './generation-job.entity.js';
import { JobError, JobHandlerRegistry } from './job-handler.js';

export interface EnqueueOptions {
  subjectId?: string;
  input?: Record<string, unknown>;
  /** AI jobs count toward the user's daily quota (default true). */
  countsTowardQuota?: boolean;
}

/** Counts a user's AI calls since a moment, for the shared daily quota. */
export type UsageSource = (userId: string, since: Date) => Promise<number>;

export interface JobView {
  id: string;
  type: JobType;
  status: GenerationJob['status'];
  subjectId: string | null;
  result: object | null;
  errorCode: string | null;
  progress: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

/**
 * Durable record + in-process runner for long AI operations (research R9).
 * Single backend instance for the MVP; swap the runner for BullMQ when scaling out.
 */
@Injectable()
export class JobsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(JobsService.name);
  private readonly inFlight = new Set<Promise<void>>();
  private readonly waiting: Array<() => void> = [];
  private running = 0;
  private readonly usageSources: UsageSource[] = [];
  private shuttingDown = false;

  constructor(
    @InjectRepository(GenerationJob)
    private readonly jobs: Repository<GenerationJob>,
    private readonly registry: JobHandlerRegistry,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  /** Jobs left queued/running by a previous process can't resume in-process: fail them visibly. */
  async onApplicationBootstrap(): Promise<void> {
    const result = await this.jobs.update(
      { status: In(['queued', 'running']) },
      { status: 'failed', errorCode: 'INTERRUPTED', finishedAt: new Date() },
    );
    if (result.affected)
      this.logger.warn(
        `Marked ${result.affected} interrupted job(s) as failed`,
      );
  }

  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    await this.waitForIdle();
  }

  async enqueue(
    userId: string,
    type: JobType,
    options: EnqueueOptions = {},
  ): Promise<GenerationJob> {
    if (!this.registry.get(type))
      throw new Error(`No handler registered for job type ${type}`);
    const countsTowardQuota = options.countsTowardQuota ?? true;
    if (countsTowardQuota) await this.assertQuota(userId);
    const job = await this.jobs.save(
      this.jobs.create({
        userId,
        type,
        subjectId: options.subjectId ?? null,
        input: options.input ?? {},
        countsTowardQuota,
        status: 'queued',
      }),
    );
    const promise = this.execute(job.id).finally(() =>
      this.inFlight.delete(promise),
    );
    this.inFlight.add(promise);
    return job;
  }

  async findForUser(userId: string, id: string): Promise<JobView | null> {
    const job = await this.jobs.findOneBy({ id, userId });
    return job ? toView(job) : null;
  }

  /** Resolves when every started job has finished (tests, graceful shutdown). */
  async waitForIdle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled(this.inFlight);
  }

  /** Other AI features (e.g. the profile assistant) report their usage so all of them share one daily budget. */
  registerUsageSource(source: UsageSource): void {
    this.usageSources.push(source);
  }

  /** Throws 429 when the user's AI usage today (jobs + registered sources) has reached the quota. */
  async assertQuota(userId: string): Promise<void> {
    const since = startOfUtcDay();
    const extra = await Promise.all(this.usageSources.map((s) => s(userId, since)));
    const used = extra.reduce((a, b) => a + b, 0) + (await this.jobs.countBy({
      userId,
      countsTowardQuota: true,
      createdAt: MoreThanOrEqual(since),
    }));
    if (used >= this.env.AI_DAILY_QUOTA) {
      throw new ApiException(
        429,
        'AI_QUOTA_EXCEEDED',
        `Daily AI limit of ${this.env.AI_DAILY_QUOTA} reached. Try again tomorrow.`,
      );
    }
  }

  private async execute(jobId: string): Promise<void> {
    await this.acquireSlot();
    try {
      if (this.shuttingDown) return;
      await this.run(jobId);
    } finally {
      this.releaseSlot();
    }
  }

  private async run(jobId: string): Promise<void> {
    const job = await this.jobs.findOneBy({ id: jobId });
    if (!job || job.status !== 'queued') return;
    const handler = this.registry.get(job.type);
    if (!handler) return;

    await this.jobs.update(
      { id: job.id },
      { status: 'running', startedAt: new Date() },
    );
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new JobError('TIMEOUT')),
      this.env.JOB_TIMEOUT_MS,
    );
    try {
      const result = await Promise.race([
        handler.handle(job, {
          signal: controller.signal,
          setProgress: async (stage) => {
            await this.jobs.update(
              { id: job.id },
              { progress: stage.slice(0, 60) },
            );
          },
        }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new JobError('TIMEOUT')),
            { once: true },
          );
        }),
      ]);
      await this.jobs.update(
        { id: job.id },
        { status: 'succeeded', result, progress: null, finishedAt: new Date() },
      );
    } catch (error) {
      const code = error instanceof JobError ? error.code : 'INTERNAL_ERROR';
      // Log the type only: messages from AI/parsing can contain resume text (PII).
      this.logger.error(
        `Job ${job.id} (${job.type}) failed: ${code}${error instanceof JobError ? '' : ` ${(error as Error)?.name}`}`,
      );
      await this.jobs.update(
        { id: job.id },
        {
          status: 'failed',
          errorCode: code,
          progress: null,
          finishedAt: new Date(),
        },
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private acquireSlot(): Promise<void> {
    if (this.running < this.env.JOB_CONCURRENCY) {
      this.running += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) =>
      this.waiting.push(() => {
        this.running += 1;
        resolve();
      }),
    );
  }

  private releaseSlot(): void {
    this.running -= 1;
    this.waiting.shift()?.();
  }
}

function toView(job: GenerationJob): JobView {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    subjectId: job.subjectId,
    result: job.result,
    errorCode: job.errorCode,
    progress: job.progress,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt,
  };
}

/** Quota days are UTC days. */
export function startOfUtcDay(now = new Date()): Date {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  return start;
}
