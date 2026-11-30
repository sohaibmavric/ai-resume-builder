import type { KeywordImportance } from '../ai/schemas/jd-analysis.schema.js';
import { normalizeTerm } from '../matching/normalizer.js';
import type { SkillCategory } from '../profile/entities/sections.entity.js';
import type { JobGaps } from './assistant-tools.js';
import { skillCategoryForKeyword } from './skill-intents.js';

export interface GapCard {
  name: string;
  category: SkillCategory;
  importance: KeywordImportance;
}

/** Missing keywords that can be suggested as "add skill" cards (certifications and the like are not skills). */
export function suggestableGaps(gaps: JobGaps): GapCard[] {
  return gaps.missing.flatMap((g) => {
    const category = skillCategoryForKeyword(g.category);
    return category
      ? [{ name: g.term, category, importance: g.importance }]
      : [];
  });
}

/**
 * Cards to create now, required first (the gaps are already ordered). `skip` holds normalized keywords that must
 * not get a card: declined, already in the profile, or that ever had a card in this conversation (so an approved
 * or rejected card is never recreated).
 */
export function newGapCards(gaps: JobGaps, skip: Set<string>): GapCard[] {
  const seen = new Set(skip);
  return suggestableGaps(gaps).filter((card) => {
    const key = normalizeTerm(card.name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
