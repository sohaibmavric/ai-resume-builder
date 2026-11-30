import type { Recommendation, RecommendationKind, ResumeRevision } from './resume-types';

/** Sections the server can rewrite from the profile (regenerate job). Anything else needs the user's facts. */
export const REWRITABLE_SECTIONS = ['summary', 'experience'] as const;

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

/** Older resumes have no `kind`: a recommendation tied to a section is treated as a rewrite, otherwise it needs input. */
export function recommendationKind(r: Pick<Recommendation, 'kind' | 'section'>): RecommendationKind {
  return r.kind ?? (r.section ? 'rewrite' : 'needs_input');
}

/** What the row's button does. Rewrites only apply where the server can regenerate; the rest go to the assistant. */
export function recommendationAction(r: Pick<Recommendation, 'kind' | 'section'>): 'apply' | 'assistant' {
  const rewritable = !!r.section && (REWRITABLE_SECTIONS as readonly string[]).includes(r.section);
  return recommendationKind(r) === 'rewrite' && rewritable ? 'apply' : 'assistant';
}

export interface RecommendationView extends Recommendation {
  /** Stable key: the server id, or a positional fallback for payloads without one. */
  key: string;
  action: 'apply' | 'assistant';
  applied: boolean;
  /** Applying is possible only with a server id (older payloads without one are not applicable). */
  canApply: boolean;
}

export function recommendationViews(revision: Pick<ResumeRevision, 'atsReport'>): RecommendationView[] {
  const applied = new Set(revision.atsReport.appliedRecommendationIds ?? []);
  return revision.atsReport.recommendations
    .map((r, i) => {
      const canApply = recommendationAction(r) === 'apply' && !!r.id;
      return {
        ...r,
        key: r.id ?? `idx-${i}`,
        action: canApply ? ('apply' as const) : ('assistant' as const),
        applied: !!r.id && applied.has(r.id),
        canApply,
      };
    })
    .sort((a, b) => Number(a.applied) - Number(b.applied) || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Undo restores the revision before the one that applied it, so it is only safe while that revision is current. */
export function canUndo(revision: Pick<ResumeRevision, 'source' | 'revisionNumber'>, view: Pick<RecommendationView, 'applied'>): boolean {
  return view.applied && revision.source === 'section_regenerate' && revision.revisionNumber > 1;
}

export interface RecommendationSummary {
  total: number;
  applied: number;
  /** Rewrites that can still be applied. */
  applicable: number;
  needsInput: number;
  high: number;
}

export function summarizeRecommendations(views: RecommendationView[]): RecommendationSummary {
  const open = views.filter((v) => !v.applied);
  return {
    total: views.length,
    applied: views.length - open.length,
    applicable: open.filter((v) => v.canApply).length,
    needsInput: open.filter((v) => v.action === 'assistant').length,
    high: open.filter((v) => v.severity === 'high').length,
  };
}

/** The message pre-filled in the assistant: the user adds the real facts; nothing is auto-written. */
export function assistantDraft(r: Pick<Recommendation, 'message' | 'section'>): string {
  const where = r.section ? ` (${r.section} section)` : '';
  return `My resume's ATS review suggested${where}: "${r.message}"\nHere is what I can honestly add from my real experience: `;
}

/** One-line version for collapsed rows. */
export function oneLine(message: string, max = 110): string {
  const flat = message.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

export interface ApplyOutcome {
  state: 'applied' | 'blocked' | 'unchanged' | 'failed';
  message: string;
}

/** Interprets the finished regenerate job. */
export function applyOutcome(job: { status: string; errorCode: string | null; result: Record<string, unknown> | null }): ApplyOutcome {
  if (job.status === 'failed') {
    const text = job.errorCode === 'SECTION_LOCKED' ? 'That section is locked. Unlock it to apply this.' : `Couldn't apply (${job.errorCode ?? 'error'}).`;
    return { state: 'failed', message: text };
  }
  const result = job.result ?? {};
  if (result.applied === false) {
    return result.blockedByGuardrails
      ? { state: 'blocked', message: "Couldn't apply without inventing facts. Your resume is unchanged." }
      : { state: 'unchanged', message: 'Nothing to change: your resume already reads this way.' };
  }
  return { state: 'applied', message: 'Applied.' };
}
