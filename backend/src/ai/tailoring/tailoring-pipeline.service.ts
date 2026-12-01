import { Injectable, Logger } from '@nestjs/common';
import { JobError } from '../../jobs/job-handler.js';
import {
  MatchScoreService,
  type KeywordReport,
} from '../../matching/match-score.service.js';
import { profileCorpus } from '../../matching/profile-text.js';
import type { ProfileAggregate } from '../../profile/profile.view.js';
import { findTemplate } from '../../rendering/catalog.js';
import { resolveDesign } from '../../rendering/template-renderer.js';
import type { AtsRecommendation, AtsReport, GuardrailReport } from '../../resumes/entities.js';
import { loadPdfText } from '../../uploads/text-extractor.js';
import {
  atsOptimizerAgent,
  bulletWriterAgent,
  factCheckAgent,
  sectionBuilderAgent,
} from '../agents/tailoring.agents.js';
import {
  FabricationGuardrail,
  type EntrySources,
} from '../guardrails/fabrication.guardrail.js';
import { AgentRunner } from '../ports/agent-runner.js';
import type { JdAnalysis } from '../schemas/jd-analysis.schema.js';
import type {
  DesignSettings,
  ResumeContent,
  SourceRef,
} from '../schemas/resume-content.schema.js';
import type { SectionPlan } from '../schemas/tailoring.schemas.js';
import {
  buildJobDigest,
  buildProfileDigest,
  type AtsReviewInput,
  type BulletWriterInput,
  type FactCheckInput,
  type SectionBuilderInput,
} from './agent-inputs.js';
import {
  assembleContent,
  contentCorpus,
  contentText,
  type WrittenBullet,
} from './content-assembler.js';
import { recommendationId, recommendationKind } from '../../resumes/recommendations.js';
import { overallAtsScore, runFormatChecks } from './format-checks.js';
import { PageFitService } from './page-fit.service.js';
import { completeBullets, completePlan } from './plan-completion.js';

export interface TailorInput {
  aggregate: ProfileAggregate;
  analysis: JdAnalysis;
  company: string | null;
  targetPages: 1 | 2;
  design?: Partial<DesignSettings>;
  preferredSummaryId?: string | null;
}

export interface TailorResult {
  content: ResumeContent;
  design: DesignSettings;
  scoreBefore: number;
  scoreAfter: number;
  keywordReport: KeywordReport;
  atsReport: AtsReport;
  guardrailReport: GuardrailReport;
  pageCount: number;
  profileVersion: number;
}

export interface EvaluateInput {
  aggregate: ProfileAggregate;
  analysis: JdAnalysis;
  company: string | null;
  content: ResumeContent;
  design: DesignSettings;
  targetPages: number;
  /** true: shrink to the target page count; false: render as-is (user edits are never trimmed). */
  fit: boolean;
}

export interface EvaluateResult {
  content: ResumeContent;
  design: DesignSettings;
  keywordReport: KeywordReport;
  checks: AtsReport['checks'];
  pageCount: number;
}

export interface RegenerateInput {
  aggregate: ProfileAggregate;
  analysis: JdAnalysis;
  content: ResumeContent;
  sectionKey: string;
  targetPages: 1 | 2;
  /** A user-approved recommendation to apply. Rephrase/reorder only; every guardrail still runs and wins. */
  instruction?: string;
}

export interface TailorContext {
  setProgress(stage: string): Promise<void>;
  signal: AbortSignal;
}

const BULLET_CONCURRENCY = 4;
const MAX_JOB_KEYWORDS = 25;
export const MAX_INSTRUCTION_CHARS = 400;

/** Total years covered by experience ranges (overlaps counted once): caps "N years" claims. */
export function yearsOfExperience(
  a: ProfileAggregate,
  today = new Date(),
): number {
  const ranges = a.experiences
    .map(
      (e) =>
        [
          new Date(e.startDate).getTime(),
          e.endDate ? new Date(e.endDate).getTime() : today.getTime(),
        ] as const,
    )
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let [curStart, curEnd] = [Number.NaN, Number.NaN];
  for (const [s, e] of ranges) {
    if (Number.isNaN(curStart)) [curStart, curEnd] = [s, e];
    else if (s <= curEnd) curEnd = Math.max(curEnd, e);
    else {
      total += curEnd - curStart;
      [curStart, curEnd] = [s, e];
    }
  }
  if (!Number.isNaN(curStart)) total += curEnd - curStart;
  return total / (365.25 * 24 * 3600 * 1000);
}

/** Names the profile vouches for (employers, schools, products, skills…): known proper nouns. */
export function profileVocabulary(a: ProfileAggregate): string[] {
  const p = a.profile;
  return [
    p.fullName ?? '',
    p.location ?? '',
    ...p.links.map((l) => l.label),
    ...a.experiences.flatMap((e) => [e.company, e.title, e.location ?? '']),
    ...a.educations.flatMap((e) => [
      e.institution,
      e.degree ?? '',
      e.fieldOfStudy ?? '',
    ]),
    ...a.certifications.flatMap((c) => [c.name, c.issuer ?? '']),
    ...a.projects.flatMap((x) => [x.name, ...x.skillsUsed]),
    ...a.skills.map((s) => s.name),
    ...a.items.flatMap((i) => [i.title, i.subtitle ?? '']),
  ].filter(Boolean);
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]!);
      }
    }),
  );
  return results;
}

/**
 * The tailoring pipeline (plan.md "Tailoring pipeline"): deterministic code orchestration of specialist agents.
 * Truthfulness is enforced in three layers: structured facts are copied by code (ContentAssembler), every AI text is
 * checked by FabricationGuardrail and the FactCheck agent, and anything that fails reverts to the user's own text.
 */
@Injectable()
export class TailoringPipelineService {
  private readonly logger = new Logger(TailoringPipelineService.name);

  constructor(
    private readonly agents: AgentRunner,
    private readonly guardrail: FabricationGuardrail,
    private readonly matcher: MatchScoreService,
    private readonly pageFit: PageFitService,
  ) {}

  async run(input: TailorInput, ctx: TailorContext): Promise<TailorResult> {
    const { aggregate: a, analysis } = input;
    if (!a.profile.fullName)
      throw new JobError(
        'PROFILE_INCOMPLETE',
        'Add your name to your profile first',
      );
    if (!a.experiences.length && !a.educations.length && !a.projects.length) {
      throw new JobError(
        'PROFILE_INCOMPLETE',
        'Add experience, education or projects first',
      );
    }
    const report: GuardrailReport = { violations: [] };

    await ctx.setProgress('analyzing_profile');
    const before = this.matcher.score(analysis, profileCorpus(a));

    await ctx.setProgress('selecting_content');
    const plan = this.validatePlan(
      await this.agents.run(
        sectionBuilderAgent,
        JSON.stringify({
          profile: buildProfileDigest(a),
          job: buildJobDigest(analysis),
          targetPages: input.targetPages,
          preferredSummaryId: input.preferredSummaryId ?? null,
        } satisfies SectionBuilderInput),
        { signal: ctx.signal },
      ),
      a,
      report,
    );

    await ctx.setProgress('writing_bullets');
    const jobKeywords = buildJobDigest(analysis)
      .keywords.slice(0, MAX_JOB_KEYWORDS)
      .map((k) => k.term);
    const vocabulary = profileVocabulary(a);
    const toWrite = plan.experiences.filter(
      (e) => e.maxBullets > 0,
    );
    const written = await mapLimit(
      toWrite,
      BULLET_CONCURRENCY,
      async (p) =>
        [
          p.entryId,
          await this.writeBullets(a, p, jobKeywords, vocabulary, report, ctx),
        ] as const,
    );
    const bullets = new Map<string, WrittenBullet[]>(written);

    await ctx.setProgress('checking_facts');
    const summary = await this.checkedSummary(
      plan,
      a,
      vocabulary,
      report,
      input.preferredSummaryId ?? null,
      ctx,
    );

    const content = assembleContent({
      aggregate: a,
      plan: this.checkedLabels(plan, a, vocabulary, report),
      bullets,
      summary,
    });

    await ctx.setProgress('fitting_page');
    const design = resolveDesign({ ...input.design, sectionOrder: input.design?.sectionOrder ?? plan.sectionOrder });
    const evaluated = await this.evaluate({
      aggregate: a,
      analysis,
      company: input.company,
      content,
      design,
      targetPages: input.targetPages,
      fit: true,
    });

    await ctx.setProgress('ats_review');
    const recommendations = await this.atsRecommendations(evaluated.content, jobKeywords, evaluated.keywordReport, evaluated.checks, ctx);

    return {
      content: evaluated.content,
      design: evaluated.design,
      scoreBefore: before.score,
      scoreAfter: evaluated.keywordReport.score,
      keywordReport: evaluated.keywordReport,
      atsReport: { overall: overallAtsScore(evaluated.keywordReport.score, evaluated.checks), checks: evaluated.checks, recommendations },
      guardrailReport: report,
      pageCount: evaluated.pageCount,
      profileVersion: a.profile.version,
    };
  }

  /**
   * Renders the real PDF (optionally shrinking it to the target), then scores keywords and runs the format checks on
   * the extracted text. Shared by generation, user edits (fit=false: the user's content is never trimmed) and
   * section regeneration.
   */
  async evaluate(params: EvaluateInput): Promise<EvaluateResult> {
    const { aggregate: a, analysis } = params;
    const metadata = {
      title: `${params.content.header.fullName} – ${analysis.roleTitle}${params.company ? ` – ${params.company}` : ''}`,
      author: params.content.header.fullName || a.profile.fullName || '',
      subject: `Resume for ${analysis.roleTitle}`,
      keywords: this.matcher.score(analysis, contentCorpus(params.content)).matched.map((m) => m.term),
    };
    const fitted = params.fit
      ? await this.pageFit.fit(params.content, params.design, params.targetPages, metadata)
      : await this.pageFit.renderOnly(params.content, params.design, metadata);
    const keywordReport = this.matcher.score(analysis, contentCorpus(fitted.content));
    const pdfText = await loadPdfText(new Uint8Array(fitted.pdf.buffer));
    const checks = runFormatChecks({
      content: fitted.content,
      templateAtsSafe: findTemplate(fitted.design.templateId)?.atsSafe ?? false,
      pdfText,
      pageCount: fitted.pdf.pageCount,
      targetPages: params.targetPages,
    });
    return { content: fitted.content, design: fitted.design, keywordReport, checks, pageCount: fitted.pdf.pageCount };
  }

  /**
   * Re-runs the AI for one section of an existing resume (FR-041). Locked bullets/sections are never changed; new
   * text goes through the same guardrail and fact check as a full generation.
   */
  async regenerateSection(
    params: RegenerateInput,
    ctx: TailorContext,
  ): Promise<{ content: ResumeContent; guardrailReport: GuardrailReport; /** Roles left unchanged because a rewrite would have needed facts the profile lacks. */ skippedRoles: number }> {
    const { aggregate: a, analysis } = params;
    const content: ResumeContent = structuredClone(params.content);
    const report: GuardrailReport = { violations: [] };
    const vocabulary = profileVocabulary(a);
    const jobKeywords = buildJobDigest(analysis).keywords.slice(0, MAX_JOB_KEYWORDS).map((k) => k.term);
    const instruction = params.instruction?.trim().slice(0, MAX_INSTRUCTION_CHARS) || undefined;

    if (params.sectionKey === 'summary') {
      if (content.summary?.locked) throw new JobError('SECTION_LOCKED');
      await ctx.setProgress('writing_summary');
      const plan = await this.agents.run(
        sectionBuilderAgent,
        JSON.stringify({
          profile: buildProfileDigest(a),
          job: buildJobDigest(analysis),
          targetPages: params.targetPages,
          preferredSummaryId: null,
          ...(instruction ? { instruction } : {}),
        } satisfies SectionBuilderInput),
        { signal: ctx.signal },
      );
      const summary = await this.checkedSummary(plan, a, vocabulary, report, null, ctx);
      // Applying a recommendation never swaps in the profile default when the AI text was rejected: keep what is there.
      const rejected = !!instruction && report.violations.length > 0;
      content.summary = !rejected && summary && summary.text ? { ...summary, locked: false } : content.summary;
      return { content, guardrailReport: report, skippedRoles: 0 };
    }

    const section = content.sections.find((s) => s.key === params.sectionKey);
    if (!section || section.kind !== 'experience') throw new JobError('SECTION_NOT_REGENERABLE');
    if (section.locked) throw new JobError('SECTION_LOCKED');
    await ctx.setProgress('writing_bullets');
    let skippedRoles = 0;
    for (const item of section.items) {
      if (item.condensed) continue;
      const locked = item.bullets.filter((b) => b.locked);
      const unlockedCount = item.bullets.length - locked.length;
      if (unlockedCount === 0) continue;
      const usedByLocked = new Set(locked.flatMap((b) => b.sourceBulletIds));
      const violationsBefore = report.violations.length;
      const written = await this.writeBullets(
        a,
        { entryId: item.entryId, relevance: 1, maxBullets: unlockedCount, condense: false },
        jobKeywords,
        vocabulary,
        report,
        ctx,
        (bulletId) => !usedByLocked.has(bulletId),
        instruction,
      );
      // A recommendation is only applied to a role when every rewrite for it passed the guardrails.
      if (instruction && report.violations.length > violationsBefore) {
        skippedRoles += 1;
        continue;
      }
      const fresh = written.map((b, i) => ({
        id: `${item.entryId}:r${Date.now().toString(36)}${i}`,
        text: b.text,
        original: b.original,
        sourceBulletIds: b.sourceBulletIds,
        status: b.status,
        keywordsUsed: b.keywordsUsed,
        locked: false,
      }));
      // Locked bullets keep their position; regenerated ones fill the remaining slots in order.
      let next = 0;
      item.bullets = item.bullets.map((b) => (b.locked ? b : fresh[next++])).filter((b): b is NonNullable<typeof b> => !!b);
    }
    return { content, guardrailReport: report, skippedRoles };
  }

  /** Drops ids that are not in the profile, then completes the plan so every profile entry is included. */
  private validatePlan(
    plan: SectionPlan,
    a: ProfileAggregate,
    report: GuardrailReport,
  ): SectionPlan {
    const ids = {
      experiences: new Set(a.experiences.map((e) => e.id)),
      skills: new Set(a.skills.map((s) => s.id)),
      projects: new Set(a.projects.map((p) => p.id)),
      educations: new Set(a.educations.map((e) => e.id)),
      certifications: new Set(a.certifications.map((c) => c.id)),
      items: new Set(a.items.map((i) => i.id)),
    };
    const unknown = (kind: string, id: string) =>
      report.violations.push({
        path: `plan.${kind}`,
        rule: 'UNKNOWN_ENTRY_ID',
        detail: id,
        action: 'removed',
      });
    const keep = <T>(
      kind: string,
      list: T[],
      key: (t: T) => string,
      valid: Set<string>,
    ) =>
      list.filter((x) =>
        valid.has(key(x)) ? true : (unknown(kind, key(x)), false),
      );

    const experiences = keep(
      'experiences',
      plan.experiences,
      (e) => e.entryId,
      ids.experiences,
    );
    // Include-everything invariant: the AI plan only orders/groups; anything it omitted is added back (plan-completion).
    return completePlan(
      {
        ...plan,
        experiences,
        skillGroups: plan.skillGroups.map((g) => ({
          ...g,
          skillIds: keep('skills', g.skillIds, (id) => id, ids.skills),
        })),
        projects: keep('projects', plan.projects, (p) => p.entryId, ids.projects),
        educationIds: keep('educations', plan.educationIds, (id) => id, ids.educations),
        certificationIds: keep('certifications', plan.certificationIds, (id) => id, ids.certifications),
        itemIds: keep('items', plan.itemIds, (id) => id, ids.items),
      },
      a,
    );
  }

  private async writeBullets(
    a: ProfileAggregate,
    planned: SectionPlan['experiences'][number],
    jobKeywords: string[],
    vocabulary: string[],
    report: GuardrailReport,
    ctx: TailorContext,
    useSource: (bulletId: string) => boolean = () => true,
    instruction?: string,
  ): Promise<WrittenBullet[]> {
    const fullEntry = a.experiences.find((e) => e.id === planned.entryId);
    if (!fullEntry) return [];
    // Regeneration excludes source bullets already represented by locked bullets.
    const entry = {
      id: fullEntry.id,
      title: fullEntry.title,
      company: fullEntry.company,
      isCurrent: fullEntry.isCurrent,
      startDate: fullEntry.startDate,
      endDate: fullEntry.endDate,
      bullets: fullEntry.bullets.filter((b) => useSource(b.id)),
    };
    const byId = new Map(entry.bullets.map((b) => [b.id, b]));
    const originals = entry.bullets.slice(0, planned.maxBullets).map((b) => ({
      text: b.text,
      original: b.text,
      sourceBulletIds: [b.id],
      keywordsUsed: [],
      status: 'original' as const,
    }));
    if (!entry.bullets.length) return [];

    let rewrite;
    try {
      rewrite = await this.agents.run(
        bulletWriterAgent,
        JSON.stringify({
          role: {
            id: entry.id,
            title: entry.title,
            company: entry.company,
            isCurrent: entry.isCurrent,
            bullets: entry.bullets.map((b) => ({ id: b.id, text: b.text })),
          },
          jobKeywords,
          maxBullets: planned.maxBullets,
          lockedBulletIds: [],
          ...(instruction ? { instruction } : {}),
        } satisfies BulletWriterInput),
        { signal: ctx.signal },
      );
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      // A failed rewrite never blocks the resume: the user's own bullets are used.
      this.logger.warn(
        `Bullet writer failed for an entry; using original bullets (${(error as Error).name})`,
      );
      return originals;
    }

    const sources: EntrySources = {
      title: entry.title,
      company: entry.company,
      dates: [entry.startDate, entry.endDate ?? ''],
      bullets: entry.bullets.map((b) => b.text),
      skillsUsed: entry.bullets.flatMap((b) => b.skillsUsed),
    };

    const checked: WrittenBullet[] = [];
    for (const [index, b] of rewrite.bullets
      .slice(0, planned.maxBullets)
      .entries()) {
      const path = `experience.${entry.id}.bullets.${index}`;
      const refs = b.sourceBulletIds.filter((id) => byId.has(id));
      if (!refs.length) {
        report.violations.push({
          path,
          rule: 'FOREIGN_SOURCE_REF',
          detail: 'Bullet did not reference this role',
          action: 'removed',
        });
        continue;
      }
      const original = refs.map((id) => byId.get(id)!.text).join(' ');
      const violations = this.guardrail.checkBullet(
        b.text,
        { ...sources, bullets: refs.map((id) => byId.get(id)!.text) },
        vocabulary,
      );
      if (violations.length) {
        for (const v of violations)
          report.violations.push({
            path,
            rule: v.rule,
            detail: v.detail,
            action: 'reverted',
          });
        checked.push({
          text: byId.get(refs[0]!)!.text,
          original: byId.get(refs[0]!)!.text,
          sourceBulletIds: [refs[0]!],
          keywordsUsed: [],
          status: 'original',
        });
        continue;
      }
      const unchanged = b.text.trim() === original.trim();
      checked.push({
        text: b.text.trim(),
        original,
        sourceBulletIds: refs,
        keywordsUsed: b.keywordsUsed,
        status: unchanged ? 'original' : 'ai',
      });
    }

    // Semantic check (scope inflation etc.) on the bullets the AI actually changed.
    const changed = checked
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => b.status === 'ai');
    if (changed.length) {
      try {
        const fact = await this.agents.run(
          factCheckAgent,
          JSON.stringify({
            sources: {
              title: entry.title,
              company: entry.company,
              bullets: entry.bullets.map((b) => b.text),
            },
            rewritten: changed.map(({ b, i }) => ({ index: i, text: b.text })),
          } satisfies FactCheckInput),
          { signal: ctx.signal },
        );
        const mapped = fact.issues.filter(
          (issue) => checked[issue.bulletIndex]?.status === 'ai',
        );
        // "Not supported" without a usable pointer is treated as "every change is suspect" (fail closed).
        const issues = fact.supported
          ? []
          : mapped.length
            ? mapped
            : changed.map(({ i }) => ({
                bulletIndex: i,
                claim: 'Unverified rewrite',
                reason: 'Fact check did not confirm this change',
              }));
        for (const issue of issues) {
          const target = checked[issue.bulletIndex];
          if (!target || target.status !== 'ai') continue;
          report.violations.push({
            path: `experience.${entry.id}.bullets.${issue.bulletIndex}`,
            rule: 'FACT_CHECK',
            detail: `${issue.claim}: ${issue.reason}`.slice(0, 300),
            action: 'reverted',
          });
          const first = byId.get(target.sourceBulletIds[0]!)!;
          checked[issue.bulletIndex] = {
            text: first.text,
            original: first.text,
            sourceBulletIds: [first.id],
            keywordsUsed: [],
            status: 'original',
          };
        }
      } catch (error) {
        if (ctx.signal.aborted) throw error;
        // Fact check unavailable: fail safe by reverting every AI-changed bullet.
        for (const { b, i } of changed) {
          report.violations.push({
            path: `experience.${entry.id}.bullets.${i}`,
            rule: 'FACT_CHECK',
            detail: 'Fact check unavailable',
            action: 'reverted',
          });
          const first = byId.get(b.sourceBulletIds[0]!)!;
          checked[i] = {
            text: first.text,
            original: first.text,
            sourceBulletIds: [first.id],
            keywordsUsed: [],
            status: 'original',
          };
        }
      }
    }
    // Two rewrites reverted to the same source would duplicate a bullet.
    const seen = new Set<string>();
    const unique = checked.filter((b) =>
      seen.has(b.text) ? false : (seen.add(b.text), true),
    );
    // Never fewer bullets than the profile entry has (rewritten or original).
    return completeBullets(unique, entry.bullets);
  }

  /** Skill-group labels are AI free text printed in the PDF: they get the same checks; failures become "Skills". */
  private checkedLabels(
    plan: SectionPlan,
    a: ProfileAggregate,
    vocabulary: string[],
    report: GuardrailReport,
  ): SectionPlan {
    const corpus = Object.values(profileCorpus(a)).filter(
      (v): v is string => !!v,
    );
    return {
      ...plan,
      skillGroups: plan.skillGroups.map((g, i) => {
        const violations = this.guardrail.checkLabel(
          g.label,
          corpus,
          vocabulary,
        );
        if (!violations.length) return g;
        for (const v of violations)
          report.violations.push({
            path: `skills.groups.${i}.label`,
            rule: v.rule,
            detail: v.detail,
            action: 'reverted',
          });
        return { ...g, label: i === 0 ? 'Skills' : `Skills (${i + 1})` };
      }),
    };
  }

  private async checkedSummary(
    plan: SectionPlan,
    a: ProfileAggregate,
    vocabulary: string[],
    report: GuardrailReport,
    preferredSummaryId: string | null,
    ctx: TailorContext,
  ): Promise<{
    text: string;
    original: string;
    sourceRefs: SourceRef[];
    status: 'ai' | 'original';
  } | null> {
    const fallback =
      a.summaries.find((s) => s.id === preferredSummaryId) ??
      a.summaries.find((s) => s.isDefault) ??
      a.summaries[0];
    const fallbackValue = fallback
      ? {
          text: fallback.text,
          original: fallback.text,
          sourceRefs: [{ type: 'summary' as const, id: fallback.id }],
          status: 'original' as const,
        }
      : null;
    const text = plan.summary.text.trim();
    if (!text) return fallbackValue;

    const corpus = Object.values(profileCorpus(a)).filter(
      (v): v is string => !!v,
    );
    const violations = this.guardrail.checkSummary(
      text,
      corpus,
      vocabulary,
      yearsOfExperience(a),
    );
    if (violations.length) {
      for (const v of violations)
        report.violations.push({
          path: 'summary',
          rule: v.rule,
          detail: v.detail,
          action: fallbackValue ? 'kept_original' : 'removed',
        });
      return fallbackValue;
    }
    const isOriginal = !!fallback && fallback.text.trim() === text;
    if (!isOriginal) {
      // Semantic check (scope/seniority inflation has no digits or names for the regex rules to catch).
      const supported = await this.factCheckText(text, a, ctx);
      if (!supported) {
        report.violations.push({
          path: 'summary',
          rule: 'FACT_CHECK',
          detail: 'Summary claims could not be verified against your profile',
          action: fallbackValue ? 'kept_original' : 'removed',
        });
        return fallbackValue;
      }
    }
    // Only ids that exist in the profile are kept as references.
    const known = new Map<string, SourceRef['type']>([
      ...a.summaries.map((s) => [s.id, 'summary'] as const),
      ...a.experiences.map((e) => [e.id, 'experience'] as const),
      ...a.experiences.flatMap((e) =>
        e.bullets.map((b) => [b.id, 'bullet'] as const),
      ),
      ...a.skills.map((s) => [s.id, 'skill'] as const),
      ...a.projects.map((p) => [p.id, 'project'] as const),
      ...a.educations.map((e) => [e.id, 'education'] as const),
      ...a.certifications.map((c) => [c.id, 'certification'] as const),
    ]);
    const sourceRefs: SourceRef[] = plan.summary.sourceIds
      .filter((id) => known.has(id))
      .slice(0, 20)
      .map((id) => ({ type: known.get(id)!, id }));
    return {
      text,
      original: fallback?.text ?? '',
      sourceRefs,
      status: isOriginal ? 'original' : 'ai',
    };
  }

  /** FactCheck on free text against the whole profile; any failure or error means "not verified". */
  private async factCheckText(
    text: string,
    a: ProfileAggregate,
    ctx: TailorContext,
  ): Promise<boolean> {
    try {
      const fact = await this.agents.run(
        factCheckAgent,
        JSON.stringify({
          sources: {
            title: a.profile.headline ?? '',
            company: '',
            bullets: [
              ...a.summaries.map((s) => s.text),
              ...a.experiences.flatMap((e) => [
                `${e.title} at ${e.company}`,
                ...e.bullets.map((b) => b.text),
              ]),
              ...a.educations.map((e) =>
                [e.degree, e.fieldOfStudy, e.institution]
                  .filter(Boolean)
                  .join(', '),
              ),
              `Skills: ${a.skills.map((s) => s.name).join(', ')}`,
              ...a.projects.flatMap((p) => [p.name, p.description ?? '', ...p.bullets]),
              ...a.certifications.map((c) => [c.name, c.issuer].filter(Boolean).join(', ')),
              ...a.items.map((i) => [i.title, i.subtitle, i.description].filter(Boolean).join(', ')),
            ],
          },
          rewritten: [{ index: 0, text }],
        } satisfies FactCheckInput),
        { signal: ctx.signal },
      );
      return fact.supported;
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      return false;
    }
  }

  private async atsRecommendations(
    content: ResumeContent,
    jobKeywords: string[],
    after: KeywordReport,
    checks: AtsReport['checks'],
    ctx: TailorContext,
  ): Promise<AtsReport['recommendations']> {
    try {
      const result = await this.agents.run(
        atsOptimizerAgent,
        JSON.stringify({
          resumeText: contentText(content),
          jobKeywords,
          keywordReport: {
            score: after.score,
            matched: after.matched.map((m) => m.term),
            missing: after.missing.map((m) => m.term),
          },
          formatChecks: checks,
        } satisfies AtsReviewInput),
        { signal: ctx.signal },
      );
      return result.recommendations.map((r) => normalizeRecommendation(r));
    } catch (error) {
      if (ctx.signal.aborted) throw error;
      return [];
    }
  }
}

/** Adds the id and enforces the kind contract server-side (see recommendations.ts). */
export function normalizeRecommendation(r: {
  severity: 'high' | 'medium' | 'low';
  message: string;
  section: string | null;
  kind: 'rewrite' | 'needs_input';
}): AtsRecommendation {
  return { id: recommendationId(r), severity: r.severity, message: r.message, section: r.section, kind: recommendationKind(r) };
}
