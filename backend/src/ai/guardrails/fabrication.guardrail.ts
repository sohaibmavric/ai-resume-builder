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
  /** ISO dates of the role; only their years are usable as numbers (never day/month parts). */
  dates: string[];
  bullets: string[];
  skillsUsed: string[];
}

/** Words that are capitalized for grammar, not because they name an entity. */
const COMMON_CAPITALIZED = new Set([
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
]);

/**
 * Words that state a quantity without digits. A rewrite may only use one if a source uses the same word.
 * ("one" is excluded: "one of the…" is grammar, not a claim.)
 */
const NUMBER_WORDS = new Set([
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
  'hundred',
  'hundreds',
  'thousand',
  'thousands',
  'million',
  'millions',
  'billion',
  'billions',
  'dozen',
  'dozens',
  'double',
  'doubled',
  'doubling',
  'triple',
  'tripled',
  'tripling',
  'quadrupled',
  'halved',
  'twofold',
  'threefold',
  'fourfold',
  'fivefold',
  'tenfold',
  'decade',
  'decades',
  'twice',
  'thrice',
]);

/** Generic words a skill-group label may use ("Cloud & DevOps", "Languages", "Core strengths"). */
const LABEL_WORDS = new Set([
  'skills',
  'skill',
  'additional',
  'other',
  'technical',
  'technologies',
  'technology',
  'tools',
  'tool',
  'platforms',
  'platform',
  'languages',
  'language',
  'programming',
  'frameworks',
  'framework',
  'libraries',
  'cloud',
  'devops',
  'infrastructure',
  'data',
  'databases',
  'database',
  'storage',
  'backend',
  'frontend',
  'web',
  'mobile',
  'testing',
  'quality',
  'security',
  'analytics',
  'ai',
  'ml',
  'machine',
  'learning',
  'soft',
  'strengths',
  'strength',
  'leadership',
  'management',
  'methodologies',
  'methods',
  'practices',
  'domain',
  'industry',
  'business',
  'core',
  'other',
  'additional',
  'key',
  'professional',
  'interpersonal',
  'communication',
  'design',
  'engineering',
  'systems',
  'operations',
  'and',
  'the',
]);

const MAGNITUDE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

interface Quantity {
  /** Canonical comparison key: numeric value (with magnitude applied), "x" suffix for multipliers. */
  key: string;
  /** The number as written, without magnitude ("40" for "40 million"). */
  core: string;
  hasMagnitude: boolean;
  /** Followed by year/years/yr/yrs (incl. "12-year"). */
  isYears: boolean;
  raw: string;
}

const WORD_VALUES: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  a: 1,
};

const YEAR_UNITS = new Set(['y', 'yr', 'yrs', 'year', 'years']);

/** Spelled-out amount with a magnitude: "one million", "two hundred" (global: use with replace/matchAll copies). */
const SPELLED_AMOUNT =
  /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|a)\s+(hundred|thousand|million|billion)\b/giu;

/**
 * Every quantity in a text: "$18K", "2 million", "two million", "40%", "3x", "10th", "500ms", "50GB", "12-year".
 * Letters glued to a number are its unit; a following thousand/million/billion is its magnitude.
 */
export function quantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  const digits =
    /\$?(\d[\d,]*(?:\.\d+)?)([\p{L}%]*)(?:\s+(thousand|million|billion|bn|mn)\b)?(\+?\s*-?\s*(?:years?|yrs?)\b)?/giu;
  for (const m of text.matchAll(digits)) {
    const core = m[1]!.replace(/,/g, '');
    // A percentage is its own kind of quantity: "30%" must not be "supported" by "30s" or "30 services".
    const isPercent = (m[2] ?? '').includes('%');
    const glued = (m[2] ?? '').toLowerCase().replace('%', '');
    const spaced = (m[3] ?? '').toLowerCase();
    const multiplier = MAGNITUDE[spaced] ?? MAGNITUDE[glued];
    const isYears = !!m[4] || YEAR_UNITS.has(glued);
    const value = Number(core) * (multiplier ?? 1);
    out.push({
      key:
        glued === 'x'
          ? `${core}x`
          : `${Number.isFinite(value) ? value : core}${isPercent ? '%' : ''}`,
      core,
      hasMagnitude: multiplier !== undefined,
      isYears,
      raw: m[0].trim(),
    });
  }
  // Spelled-out amounts with a magnitude: "one million", "two hundred thousand" (value-compared like digits).
  const words = new RegExp(SPELLED_AMOUNT.source, 'giu');
  for (const m of text.matchAll(words)) {
    const base = WORD_VALUES[m[1]!.toLowerCase()]!;
    const value =
      base *
      (m[2]!.toLowerCase() === 'hundred'
        ? 100
        : MAGNITUDE[m[2]!.toLowerCase()]!);
    out.push({
      key: String(value),
      core: String(value),
      hasMagnitude: true,
      isYears: false,
      raw: m[0],
    });
  }
  return out;
}

function numberWords(text: string): string[] {
  return normalizeText(text)
    .split(/[\s/-]+/)
    .filter((w) => NUMBER_WORDS.has(w));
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

/** Capitalized words (any script) that are not sentence-initial: candidate entity names. */
function properNounCandidates(text: string): string[] {
  const out: string[] = [];
  const tokens = text.split(/\s+/);
  tokens.forEach((raw, i) => {
    const word = raw.replace(/^[("'“‘]+|[)"'”’.,;:!?]+$/gu, '');
    if (!/^\p{Lu}[\p{L}\p{N}+#.&-]*$/u.test(word)) return;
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
    const years = sources.dates
      .map((d) => d.slice(0, 4))
      .filter((y) => /^\d{4}$/.test(y));
    return [
      ...this.numbers(text, [...sourceTexts, ...years], null),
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

  /** Short free text (e.g. a skill-group label) must not introduce anything the profile does not contain. */
  checkLabel(
    text: string,
    profileCorpus: string[],
    profileVocabulary: string[],
  ): GuardrailViolation[] {
    const vocabulary = wordSet([...profileCorpus, ...profileVocabulary]);
    const lexicon = new Set(
      SKILLS_LEXICON.flatMap(({ term }) => term.split(' ')),
    );
    const unknownWords = normalizeText(text)
      .split(/[\s/&,+-]+/)
      .filter(
        (w) =>
          w &&
          !LABEL_WORDS.has(w) &&
          !vocabulary.has(w) &&
          !vocabulary.has(w.replace(/s$/, '')) &&
          !lexicon.has(w),
      );
    return [
      ...this.numbers(text, profileCorpus, null),
      // Category words ("DevOps", "Machine Learning") are labels here, not claimed skills.
      ...this.skills(text, profileCorpus).filter(
        (v) =>
          !/"(.+)"/
            .exec(v.detail)?.[1]
            ?.split(' ')
            .every((w) => LABEL_WORDS.has(w)),
      ),
      ...unknownWords.map((w) => ({
        rule: 'UNKNOWN_PROPER_NOUN' as const,
        detail: `"${w}" in a section label is not in your profile`,
      })),
    ];
  }

  private numbers(
    text: string,
    sources: string[],
    maxYears: number | null,
  ): GuardrailViolation[] {
    const sourceQuantities = sources.flatMap(quantities);
    const allowedKeys = new Set(sourceQuantities.map((q) => q.key));
    // A bare number in the source ("40%", "12 services") vouches for the same bare number only.
    const allowedCores = new Set(
      sourceQuantities.filter((q) => !q.hasMagnitude).map((q) => q.core),
    );
    const violations: GuardrailViolation[] = [];

    for (const q of quantities(text)) {
      // Year claims are judged only against actual experience: "12 years" must not pass because "12 services" exists.
      if (maxYears !== null && q.isYears) {
        if (Number(q.core) <= Math.floor(maxYears)) continue;
        violations.push({
          rule: 'NUMBER_NOT_IN_SOURCE',
          detail: `"${q.raw}" exceeds your experience (${Math.floor(maxYears)} years)`,
        });
        continue;
      }
      if (
        allowedKeys.has(q.key) ||
        (!q.hasMagnitude &&
          !q.key.endsWith('x') &&
          // A percentage must appear as a percentage in the source ("30%" is not vouched for by "30s").
          !q.key.endsWith('%') &&
          allowedCores.has(q.core))
      )
        continue;
      violations.push({
        rule: 'NUMBER_NOT_IN_SOURCE',
        detail: `"${q.raw}" does not appear in your profile`,
      });
    }

    const sourceWords = new Set(sources.flatMap(numberWords));
    // Spelled-out amounts ("two million") were already compared by value above.
    const withoutAmounts = text.replace(SPELLED_AMOUNT, ' ');
    for (const word of new Set(numberWords(withoutAmounts))) {
      if (!sourceWords.has(word))
        violations.push({
          rule: 'NUMBER_NOT_IN_SOURCE',
          detail: `"${word}" states a quantity your profile does not`,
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
