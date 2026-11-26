import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import {
  jdAgentInput,
  jdAnalyzerAgent,
} from '../ai/agents/jd-analyzer.agent.js';
import { AgentRunner } from '../ai/ports/agent-runner.js';
import type {
  JdAnalysis,
  KeywordImportance,
} from '../ai/schemas/jd-analysis.schema.js';
import type { GenerationJob } from '../jobs/generation-job.entity.js';
import {
  JobError,
  JobHandlerRegistry,
  type JobContext,
  type JobHandler,
} from '../jobs/job-handler.js';
import { normalizeTerm } from '../matching/normalizer.js';
import { JobDescription } from './job-description.entity.js';

const RANK: Record<KeywordImportance, number> = {
  required: 3,
  preferred: 2,
  mentioned: 1,
};

/** Dedupe keywords by canonical form (keep the most important), drop empties. */
export function cleanAnalysis(analysis: JdAnalysis): JdAnalysis {
  const byKey = new Map<string, JdAnalysis['keywords'][number]>();
  for (const k of analysis.keywords) {
    const key = normalizeTerm(k.term);
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || RANK[k.importance] > RANK[prev.importance]) {
      byKey.set(key, {
        ...k,
        synonyms: [...new Set([...(prev?.synonyms ?? []), ...k.synonyms])],
      });
    }
  }
  return { ...analysis, keywords: [...byKey.values()] };
}

@Injectable()
export class AnalyzeJdHandler implements JobHandler {
  readonly type = 'analyze_jd' as const;

  constructor(
    @InjectRepository(JobDescription)
    private readonly jds: Repository<JobDescription>,
    private readonly agents: AgentRunner,
    registry: JobHandlerRegistry,
  ) {
    registry.register(this);
  }

  async handle(
    job: GenerationJob,
    context: JobContext,
  ): Promise<Record<string, unknown>> {
    const jd = job.subjectId
      ? await this.jds.findOneBy({ id: job.subjectId, userId: job.userId })
      : null;
    if (!jd) throw new JobError('JD_NOT_FOUND');
    try {
      await context.setProgress('extracting_keywords');
      const analysis = cleanAnalysis(
        await this.agents.run(jdAnalyzerAgent, jdAgentInput(jd), {
          signal: context.signal,
        }),
      );
      if (context.signal.aborted) throw new JobError('TIMEOUT');
      await this.jds.update(
        { id: jd.id },
        {
          analysis,
          analysisStatus: 'done',
          analysisError: null,
          analyzedAt: new Date(),
          model: jdAnalyzerAgent.name,
        },
      );
      return { jobDescriptionId: jd.id, keywords: analysis.keywords.length };
    } catch (error) {
      const code = error instanceof JobError ? error.code : 'AI_FAILED';
      await this.jds.update(
        { id: jd.id },
        { analysisStatus: 'failed', analysisError: code },
      );
      throw error instanceof JobError ? error : new JobError(code);
    }
  }
}
