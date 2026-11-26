import { Injectable } from '@nestjs/common';
import type {
  JdAnalysis,
  KeywordCategory,
  KeywordImportance,
} from '../ai/schemas/jd-analysis.schema.js';
import {
  containsTerm,
  normalizeTerm,
  normalizeText,
  prepareCorpus,
} from './normalizer.js';

/** Where a keyword can be found; placement drives ATS advice ("put critical keywords in the summary"). */
export type Placement =
  'summary' | 'skills' | 'experience' | 'education' | 'other';

export type CorpusSections = Partial<Record<Placement, string>>;

export interface KeywordHit {
  term: string;
  category: KeywordCategory;
  importance: KeywordImportance;
  weight: number;
  placement: Placement[];
}

export interface KeywordReport {
  score: number;
  matched: KeywordHit[];
  missing: Array<Omit<KeywordHit, 'placement'>>;
}

const IMPORTANCE_WEIGHT: Record<KeywordImportance, number> = {
  required: 3,
  preferred: 2,
  mentioned: 1,
};
const CATEGORY_FACTOR: Record<KeywordCategory, number> = {
  hard_skill: 1,
  tool: 1,
  certification: 1,
  domain: 0.8,
  responsibility: 0.6,
  soft_skill: 0.4,
};

const STOPWORDS = new Set([
  'and',
  'the',
  'with',
  'for',
  'from',
  'into',
  'that',
  'this',
  'your',
  'our',
  'their',
  'across',
  'using',
  'build',
  'building',
  'work',
  'working',
  'team',
  'teams',
  'ensure',
  'strong',
  'experience',
  'ability',
  'able',
  'will',
  'within',
]);

/** Very light stemming so "design"/"designed"/"designs" and "api"/"apis" meet. */
function stem(word: string): string {
  return word.length > 4
    ? word.replace(/(ing|ed|es|s)$/, '')
    : word.replace(/s$/, '');
}

function wordsOf(text: string): string[] {
  return normalizeText(text)
    .split(/[\s/-]+/)
    .filter(Boolean);
}

/**
 * Deterministic, explainable JD match score (research R6, FR-022): the same analysis and text always give the
 * same score. 100 × Σ weight(matched) / Σ weight(all).
 */
@Injectable()
export class MatchScoreService {
  score(analysis: JdAnalysis, sections: CorpusSections): KeywordReport {
    const placements = Object.keys(sections) as Placement[];
    const corpora = new Map(
      placements.map((p) => [p, prepareCorpus(sections[p] ?? '')]),
    );
    // Raw (not synonym-folded) stemmed words, for phrase-style keywords.
    const words = new Map(
      placements.map((p) => [p, new Set(wordsOf(sections[p] ?? '').map(stem))]),
    );

    const seen = new Set<string>();
    const matched: KeywordHit[] = [];
    const missing: KeywordReport['missing'] = [];
    let total = 0;
    let gained = 0;

    for (const keyword of analysis.keywords) {
      const key = normalizeTerm(keyword.term);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const weight =
        IMPORTANCE_WEIGHT[keyword.importance] *
        CATEGORY_FACTOR[keyword.category];
      total += weight;
      const variants = [keyword.term, ...keyword.synonyms];
      const placement = placements.filter(
        (p) =>
          variants.some((v) => containsTerm(corpora.get(p)!, v)) ||
          (isPhraseCategory(keyword.category) &&
            phraseCovered(keyword.term, words.get(p)!)) ||
          singleWordStemMatch(variants, words.get(p)!),
      );
      const hit = {
        term: keyword.term,
        category: keyword.category,
        importance: keyword.importance,
        weight,
      };
      if (placement.length) {
        matched.push({ ...hit, placement });
        gained += weight;
      } else {
        missing.push(hit);
      }
    }

    const byWeight = (a: { weight: number }, b: { weight: number }) =>
      b.weight - a.weight;
    return {
      score: total ? Math.round((100 * gained) / total) : 0,
      matched: matched.sort(byWeight),
      missing: missing.sort(byWeight),
    };
  }
}

/** "Mentoring" matches "mentored"; still whole words only, so "java" never matches "javascript". */
function singleWordStemMatch(variants: string[], corpusWords: Set<string>): boolean {
  return variants.some((v) => {
    const w = wordsOf(v);
    return w.length === 1 && w[0]!.length > 4 && corpusWords.has(stem(w[0]!));
  });
}

function isPhraseCategory(category: KeywordCategory): boolean {
  return category === 'responsibility' || category === 'domain';
}

/** Long phrases ("design scalable APIs") match when ≥ 60% of their meaningful words appear. */
function phraseCovered(phrase: string, corpusWords: Set<string>): boolean {
  const significant = wordsOf(phrase)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map(stem);
  if (significant.length < 2) return false;
  const found = significant.filter((w) => corpusWords.has(w)).length;
  return found / significant.length >= 0.6;
}
