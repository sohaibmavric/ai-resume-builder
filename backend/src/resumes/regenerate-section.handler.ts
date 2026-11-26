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
import { RevisionService } from './revision.service.js';

export interface RegenerateJobInput {
  resumeId: string;
  sectionKey: string;
  expectedRevision?: number;
}

/** regenerate_section: re-runs the AI for one section, keeping locked content, and saves a new revision. */
@Injectable()
export class RegenerateSectionHandler implements JobHandler {
  readonly type = 'regenerate_section' as const;

  constructor(
    private readonly pipeline: TailoringPipelineService,
    private readonly revisions: RevisionService,
    private readonly jds: JobDescriptionsService,
    private readonly profiles: ProfileRepository,
    registry: JobHandlerRegistry,
  ) {
    registry.register(this);
  }

  async handle(
    job: GenerationJob,
    context: JobContext,
  ): Promise<Record<string, unknown>> {
    const input = job.input as RegenerateJobInput;
    const { resume, revision } = await this.revisions
      .current(job.userId, input.resumeId)
      .catch(() => {
        throw new JobError('RESUME_NOT_FOUND');
      });
    const jd = await this.jds.findOwned(job.userId, resume.jobDescriptionId);
    if (!jd.analysis) throw new JobError('JD_NOT_READY');
    const aggregate = await this.profiles.loadAggregate(job.userId);

    const result = await this.pipeline.regenerateSection(
      {
        aggregate,
        analysis: jd.analysis,
        content: revision.content,
        sectionKey: input.sectionKey,
        targetPages: resume.targetPages,
      },
      context,
    );
    if (context.signal.aborted) throw new JobError('TIMEOUT');
    await context.setProgress('saving');
    const saved = await this.revisions.save(
      job.userId,
      resume.id,
      () => ({ content: result.content }),
      {
        source: 'section_regenerate',
        expectedRevision: revision.revisionNumber,
        fit: true,
        guardrail: result.guardrailReport,
      },
    );
    return {
      resumeId: resume.id,
      revisionId: saved.id,
      sectionKey: input.sectionKey,
    };
  }
}
