import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { resumeParserAgent } from '../ai/agents/resume-parser.agent.js';
import { AgentRunner } from '../ai/ports/agent-runner.js';
import type { GenerationJob } from '../jobs/generation-job.entity.js';
import {
  JobError,
  JobHandlerRegistry,
  type JobContext,
  type JobHandler,
} from '../jobs/job-handler.js';
import { ResumeUpload } from './resume-upload.entity.js';

/** parse_upload: extracted resume text → ProfileDraft via ResumeParserAgent. */
@Injectable()
export class ParseUploadHandler implements JobHandler {
  readonly type = 'parse_upload' as const;

  constructor(
    @InjectRepository(ResumeUpload)
    private readonly uploads: Repository<ResumeUpload>,
    private readonly agents: AgentRunner,
    registry: JobHandlerRegistry,
  ) {
    registry.register(this);
  }

  async handle(
    job: GenerationJob,
    context: JobContext,
  ): Promise<Record<string, unknown>> {
    const upload = job.subjectId
      ? await this.uploads.findOneBy({ id: job.subjectId, userId: job.userId })
      : null;
    if (!upload) throw new JobError('UPLOAD_NOT_FOUND');
    try {
      await context.setProgress('reading_resume');
      const draft = await this.agents.run(
        resumeParserAgent,
        upload.extractedText,
        { signal: context.signal },
      );
      // A timed-out job must not write results after it was marked failed.
      if (context.signal.aborted) throw new JobError('TIMEOUT');
      await this.uploads.update(
        { id: upload.id },
        { status: 'parsed', draft, errorCode: null, parsedAt: new Date() },
      );
      return {
        uploadId: upload.id,
        experiences: draft.experiences.length,
        skills: draft.skills.length,
      };
    } catch (error) {
      const code = error instanceof JobError ? error.code : 'AI_FAILED';
      await this.uploads.update(
        { id: upload.id },
        { status: 'failed', errorCode: code },
      );
      throw error instanceof JobError ? error : new JobError(code);
    }
  }
}
