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
import type { ResumeContent } from '../ai/schemas/resume-content.schema.js';
import type { GuardrailReport } from './entities.js';
import { ProfileRepository } from '../profile/profile.repository.js';
import { RevisionService } from './revision.service.js';

export interface RegenerateStep {
  sectionKey: string;
  /** Recommendation text to apply (rephrase/reorder only). */
  instruction?: string;
  /** Recommendation id(s), comma-separated when several were combined into one instruction. */
  recommendationId?: string;
}

export interface RegenerateJobInput {
  resumeId: string;
  /** Single-section form (kept for existing callers). */
  sectionKey?: string;
  instruction?: string;
  recommendationId?: string;
  /** Several sections in order, saved as ONE revision. */
  steps?: RegenerateStep[];
  expectedRevision?: number;
}

/** Visible text of a section, to tell whether regeneration actually changed anything. */
function sectionText(content: ResumeContent, key: string): string {
  if (key === 'summary') return content.summary?.text ?? '';
  const section = content.sections.find((s) => s.key === key);
  return section?.kind === 'experience'
    ? section.items.map((i) => i.bullets.map((b) => b.text).join('\n')).join('\n---\n')
    : '';
}

/**
 * regenerate_section: re-runs the AI for one section (optionally guided by a recommendation), keeping locked
 * content, and saves a new revision. When a recommendation is being applied and the guardrails leave the text
 * unchanged, nothing is saved ({ applied: false }).
 */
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
    const steps: RegenerateStep[] =
      input.steps ??
      (input.sectionKey
        ? [{ sectionKey: input.sectionKey, instruction: input.instruction, recommendationId: input.recommendationId }]
        : []);
    if (!steps.length) throw new JobError('SECTION_NOT_REGENERABLE');
    const { resume, revision } = await this.revisions
      .current(job.userId, input.resumeId)
      .catch(() => {
        throw new JobError('RESUME_NOT_FOUND');
      });
    const jd = await this.jds.findOwned(job.userId, resume.jobDescriptionId);
    if (!jd.analysis) throw new JobError('JD_NOT_READY');
    const aggregate = await this.profiles.loadAggregate(job.userId);

    let content = revision.content;
    const guardrail: GuardrailReport = { violations: [] };
    const applied: string[] = [];
    const partial: string[] = [];
    const skipped: string[] = [];
    let changedAny = false;
    for (const step of steps) {
      const ids = step.recommendationId?.split(',').filter(Boolean) ?? [];
      const before = sectionText(content, step.sectionKey);
      const result = await this.pipeline.regenerateSection(
        {
          aggregate,
          analysis: jd.analysis,
          content,
          sectionKey: step.sectionKey,
          targetPages: resume.targetPages,
          instruction: step.instruction,
        },
        context,
      );
      if (context.signal.aborted) throw new JobError('TIMEOUT');
      guardrail.violations.push(...result.guardrailReport.violations);
      const changed = sectionText(result.content, step.sectionKey) !== before;
      // Plain regeneration always saves; applying a recommendation only counts when something changed.
      if (step.instruction && !changed) {
        skipped.push(...ids);
        continue;
      }
      content = result.content;
      changedAny = true;
      // Never mark a recommendation applied if any part of it was held back by the guardrails.
      (result.skippedRoles > 0 ? partial : applied).push(...ids);
    }

    const isApply = steps.some((s) => s.instruction);
    const blockedByGuardrails = guardrail.violations.length > 0;
    const outcome = {
      appliedRecommendationIds: applied,
      partialRecommendationIds: partial,
      skippedRecommendationIds: skipped,
      partial: partial.length > 0,
      blockedByGuardrails,
    };
    if (isApply && !changedAny) {
      return {
        resumeId: resume.id,
        revisionId: revision.id,
        sectionKey: steps[0]!.sectionKey,
        applied: false,
        ...outcome,
      };
    }

    await context.setProgress('saving');
    const saved = await this.revisions.save(
      job.userId,
      resume.id,
      () => ({ content }),
      {
        source: 'section_regenerate',
        // A change made between enqueue and run must fail with 412, not be silently overwritten.
        expectedRevision: input.expectedRevision ?? revision.revisionNumber,
        fit: true,
        guardrail,
        appliedRecommendationIds: applied.length
          ? [...new Set([...(revision.atsReport.appliedRecommendationIds ?? []), ...applied])]
          : undefined,
      },
    );
    return {
      resumeId: resume.id,
      revisionId: saved.id,
      sectionKey: steps[0]!.sectionKey,
      applied: isApply && applied.length > 0,
      ...outcome,
    };
  }
}
