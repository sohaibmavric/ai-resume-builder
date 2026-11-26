import { Injectable } from '@nestjs/common';
import {
  containsTerm,
  normalizeText,
  prepareCorpus,
} from '../../matching/normalizer.js';
import { SKILLS_LEXICON } from '../../matching/skills-lexicon.js';

export type GuardrailRule =
  | 'NUMBER_NOT_IN_SOURCE'
  | 'SKILL_NOT_IN_SOURCE'
  | 'UNKNOWN_PROPER_NOUN'
  | 'FOREIGN_SOURCE_REF'
  | 'UNKNOWN_ENTRY_ID'
  | 'FACT_CHECK';

export interface GuardrailViolation {
  rule: GuardrailRule;
  detail: string;
}

/** Everything one experience entry can vouch for. */
export interface EntrySources {
  title: string;
  company: string;
  dates: string[];
  bullets: string[];
  skillsUsed: string[];
}

/** Words that are capitalized for grammar, not because they name an entity. */
const COMMON_CAPITALIZED = new Set(
  [
    'i',
    'a',
    'an',
    'the',
    'and',
    'or',
    'for',
    'with',
    'by',
    'to',
    'of',
    'in',
    'on',
    'at',
    'from',
    'as',
    'via',
    'jan',
    'january',
    'feb',
    'february',
    'mar',
    'march',
    'apr',
    'april',
    'may',
    'jun',
    'june',
    'jul',
    'july',
    'aug',
    'august',
    'sep',
    'sept',
    'september',
    'oct',
    'october',
    'nov',
    'november',
    'dec',
    'december',
    'q1',
    'q2',
    'q3',
    'q4',
    'api',
    'apis',
    'ui',
    'ux',
    'kpi',
    'kpis',
    'roi',
    'sla',
    'slas',
    'okr',
    'okrs',
    'mvp',
    'saas',
    'b2b',
    'b2c',
    'ci',
    'cd',
    'qa',
    'sdk',
    'sdks',
    'cli',
    'crm',
    'erp',
    'hr',
    'it',
    'ml',
    'ai',
    'llm',
    'llms',
    'etl',
    'p95',
    'p99',
    'us',
    'eu',
  ].map((w) => w.toLowerCase()),
);

/** "$18K" → "18k", "40%" → "40", "2,000" → "2000", "1.5M" → "1.5m". */
function numberTokens(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(
    /\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|b|bn|x)?(?![\w])/gi,
  )) {
    const core = m[1]!.replace(/,/g, '');
    const suffix = (m[2] ?? '').toLowerCase().replace('bn', 'b');
    out.push(core + suffix);
  }
  return out;
}

function numbersAllowed(sources: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const s of sources) {
    for (const n of numberTokens(s)) {
      allowed.add(n);
      allowed.add(n.replace(/[kmbx]$/, ''));
    }
  }
  return allowed;
}

/** Lexicon skills mentioned in a text. */
function lexiconSkills(text: string): string[] {
  const corpus = prepareCorpus(text);
  return SKILLS_LEXICON.filter(({ term }) => containsTerm(corpus, term)).map(
    (s) => s.term,
  );
}

function wordSet(texts: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of texts) {
    for (const w of normalizeText(t).split(/[\s/-]+/)) {
      if (!w) continue;
      set.add(w);
      set.add(w.replace(/s$/, ''));
    }
  }
  return set;
}

/** Capitalized words that are not sentence-initial: candidate entity names (employers, products, people). */
function properNounCandidates(text: string): string[] {
  const out: string[] = [];
  const tokens = text.split(/\s+/);
  tokens.forEach((raw, i) => {
    const word = raw.replace(/^[("'“‘]+|[)"'”’.,;:!?]+$/g, '');
    if (!/^[A-Z][A-Za-z0-9+#.&-]*$/.test(word)) return;
    const prev = tokens[i - 1] ?? '';
    const sentenceStart = i === 0 || /[.:;!?]$/.test(prev);
    if (sentenceStart) return;
    out.push(word);
  });
  return out;
}

/**
 * Deterministic no-fabrication checks (Constitution I, research R3 layer 2). Pure and unit-tested; the pipeline
 * reverts any item with a violation to its original profile text and reports it to the user.
 */
@Injectable()
export class FabricationGuardrail {
  /** A rewritten experience bullet against the role it came from. */
  checkBullet(
    text: string,
    sources: EntrySources,
    profileVocabulary: string[],
  ): GuardrailViolation[] {
    const sourceTexts = [
      sources.title,
      sources.company,
      ...sources.bullets,
      ...sources.skillsUsed,
    ];
    return [
      ...this.numbers(text, [...sourceTexts, ...sources.dates], null),
      ...this.skills(text, sourceTexts),
      ...this.properNouns(text, [...sourceTexts, ...profileVocabulary]),
    ];
  }

  /**
   * A generated summary against the whole profile. Year counts are allowed up to the candidate's actual total
   * experience (computed from dates), so "8 years" passes for 8.7 years but "12 years" does not.
   */
  checkSummary(
    text: string,
    profileCorpus: string[],
    profileVocabulary: string[],
    yearsOfExperience: number,
  ): GuardrailViolation[] {
    return [
      ...this.numbers(text, profileCorpus, yearsOfExperience),
      ...this.skills(text, profileCorpus),
      ...this.properNouns(text, [...profileCorpus, ...profileVocabulary]),
    ];
  }

  private numbers(
    text: string,
    sources: string[],
    maxYears: number | null,
  ): GuardrailViolation[] {
    const allowed = numbersAllowed(sources);
    const violations: GuardrailViolation[] = [];
    for (const m of text.matchAll(
      /\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|b|bn|x)?(\+)?(\s+years?)?(?![\w])/gi,
    )) {
      const core = m[1]!.replace(/,/g, '');
      const suffix = (m[2] ?? '').toLowerCase().replace('bn', 'b');
      // Year claims are judged only against actual experience: "12 years" must not pass because "12 services" exists.
      if (maxYears !== null && m[4]) {
        if (Number(core) <= Math.floor(maxYears)) continue;
        violations.push({
          rule: 'NUMBER_NOT_IN_SOURCE',
          detail: `"${m[0].trim()}" exceeds your experience (${Math.floor(maxYears)} years)`,
        });
        continue;
      }
      if (allowed.has(core + suffix) || (!suffix && allowed.has(core)))
        continue;
      violations.push({
        rule: 'NUMBER_NOT_IN_SOURCE',
        detail: `"${m[0].trim()}" does not appear in your profile`,
      });
    }
    if (
      /~\s?\d|approx(?:\.|imately)?\s+\d|about\s+\d|nearly\s+\d|over\s+\d|\d\s?\+\s?%/i.test(
        text,
      )
    ) {
      violations.push({
        rule: 'NUMBER_NOT_IN_SOURCE',
        detail: 'Approximated numbers are not allowed',
      });
    }
    return violations;
  }

  private skills(text: string, sources: string[]): GuardrailViolation[] {
    const sourceCorpus = prepareCorpus(sources.join('\n'));
    return lexiconSkills(text)
      .filter((skill) => !containsTerm(sourceCorpus, skill))
      .map((skill) => ({
        rule: 'SKILL_NOT_IN_SOURCE' as const,
        detail: `"${skill}" is not mentioned in the source`,
      }));
  }

  private properNouns(text: string, known: string[]): GuardrailViolation[] {
    const vocabulary = wordSet(known);
    const lexicon = new Set(
      SKILLS_LEXICON.flatMap(({ term }) => term.split(' ')),
    );
    const violations: GuardrailViolation[] = [];
    for (const word of properNounCandidates(text)) {
      const w = normalizeText(word);
      if (
        !w ||
        COMMON_CAPITALIZED.has(w) ||
        vocabulary.has(w) ||
        vocabulary.has(w.replace(/s$/, ''))
      )
        continue;
      // Lexicon skills are judged by the skills rule (with source context), not as names.
      if (lexicon.has(w)) continue;
      violations.push({
        rule: 'UNKNOWN_PROPER_NOUN',
        detail: `"${word}" is not in your profile`,
      });
    }
    return violations;
  }
}
