import { createHash } from 'node:crypto';
import type { AtsRecommendation, RecommendationKind } from './entities.js';

/** Sections whose text the regenerate job can re-write from the profile. */
export const REWRITABLE_SECTIONS: ReadonlySet<string> = new Set(['summary', 'experience']);

/** Stable id from the content, so the same recommendation keeps its id across edits and re-reads. */
export function recommendationId(r: { severity: string; message: string; section: string | null }): string {
  return `rec_${createHash('sha1').update(`${r.severity}|${r.section ?? ''}|${r.message}`).digest('hex').slice(0, 12)}`;
}

/** Only summary/experience recommendations can be applied by rewriting; the rest need facts from the user. */
export function recommendationKind(r: { kind?: RecommendationKind; section: string | null }): RecommendationKind {
  const wanted = r.kind ?? 'rewrite';
  return wanted === 'rewrite' && !!r.section && REWRITABLE_SECTIONS.has(r.section) ? 'rewrite' : 'needs_input';
}

/** Fills id/kind for recommendations stored before they existed. */
export function resolveRecommendations(list: AtsRecommendation[]): Array<AtsRecommendation & { id: string; kind: RecommendationKind }> {
  return list.map((r) => ({ ...r, id: r.id ?? recommendationId(r), kind: recommendationKind(r) }));
}
