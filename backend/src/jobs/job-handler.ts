import { Injectable } from '@nestjs/common';
import type { GenerationJob, JobType } from './generation-job.entity.js';

export interface JobContext {
  /** Short machine-readable stage name shown to the user while the job runs (e.g. `writing_bullets`). */
  setProgress(stage: string): Promise<void>;
  /** Aborted when the job times out; pass it to AI calls. */
  signal: AbortSignal;
}

/** A job's work. Returns a small JSON result (ids only, never PII). */
export interface JobHandler {
  readonly type: JobType;
  handle(
    job: GenerationJob,
    context: JobContext,
  ): Promise<Record<string, unknown>>;
}

/** A failure with a stable code the API exposes as `errorCode`. */
export class JobError extends Error {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(message);
    this.name = 'JobError';
  }
}

/** Handlers register themselves from their constructor: `registry.register(this)`. */
@Injectable()
export class JobHandlerRegistry {
  private readonly handlers = new Map<JobType, JobHandler>();

  /** `replace` lets tests swap a handler; in the app every type has exactly one handler. */
  register(handler: JobHandler, options: { replace?: boolean } = {}): void {
    if (this.handlers.has(handler.type) && !options.replace)
      throw new Error(`Duplicate job handler for ${handler.type}`);
    this.handlers.set(handler.type, handler);
  }

  get(type: JobType): JobHandler | undefined {
    return this.handlers.get(type);
  }
}
