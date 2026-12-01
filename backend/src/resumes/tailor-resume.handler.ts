import { Injectable } from '@nestjs/common';
import { TailoringPipelineService } from '../ai/tailoring/tailoring-pipeline.service.js';
import { JobDescriptionsService } from '../job-descriptions/job-descriptions.service.js';
import type { GenerationJob } from '../jobs/generation-job.entity.js';
import {
  JobError,
  JobHandlerRegistry,
  type JobContext,
  type JobHandler,
} from '../jobs/job-handler.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import { ResumesService, type GenerateInput } from './resumes.service.js';

/** tailor_resume: runs the pipeline, then stores the resume + revision #1. Result carries ids only. */
@Injectable()
export class TailorResumeHandler implements JobHandler {
  readonly type = 'tailor_resume' as const;

  constructor(
    private readonly pipeline: TailoringPipelineService,
    private readonly jds: JobDescriptionsService,
    private readonly profiles: ProfileRepository,
    private readonly resumes: ResumesService,
    registry: JobHandlerRegistry,
  ) {
    registry.register(this);
  }

  async handle(
    job: GenerationJob,
    context: JobContext,
  ): Promise<Record<string, unknown>> {
    const input = job.input as GenerateInput;
    const jd = await this.jds
      .findOwned(job.userId, input.jobDescriptionId)
      .catch(() => null);
    if (!jd?.analysis) throw new JobError('JD_NOT_READY');
    const aggregate = await this.profiles.loadAggregate(job.userId);
    const result = await this.pipeline.run(
      {
        aggregate,
        analysis: jd.analysis,
        company: jd.company,
        targetPages: input.targetPages,
        design: input.design,
        preferredSummaryId: input.summaryVariantId ?? null,
      },
      context,
    );
    // A timed-out job must not create a resume after it was marked failed.
    if (context.signal.aborted) throw new JobError('TIMEOUT');
    await context.setProgress('saving');
    const saved = await this.resumes.saveGenerated(
      job.userId,
      jd,
      input,
      result,
    );
    return {
      ...saved,
      scoreBefore: result.scoreBefore,
      scoreAfter: result.scoreAfter,
    };
  }
}
