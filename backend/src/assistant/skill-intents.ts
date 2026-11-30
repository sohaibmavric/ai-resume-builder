import type { KeywordCategory } from '../ai/schemas/jd-analysis.schema.js';
import { normalizeTerm } from '../matching/normalizer.js';
import type { SkillCategory } from '../profile/entities/sections.entity.js';
import type { JobGaps } from './assistant-tools.js';

export interface SkillIntent {
  kind: 'add' | 'remove';
  name: string;
}

/** Single source of truth for job keyword → profile skill category. Certifications are not skills (null). */
const CATEGORY: Record<KeywordCategory, SkillCategory | null> = {
  hard_skill: 'technical',
  tool: 'tool',
  certification: null,
  domain: 'domain',
  responsibility: 'technical',
  soft_skill: 'soft',
};

export function skillCategoryForKeyword(
  category: KeywordCategory,
): SkillCategory | null {
  return CATEGORY[category];
}

/** Category of a skill: the job keyword's category when it is a known gap, else 'technical'. */
export function skillCategoryFor(
  gaps: JobGaps | null,
  name: string,
): SkillCategory {
  const key = normalizeTerm(name);
  const gap = gaps?.missing.find((g) => normalizeTerm(g.term) === key);
  return (gap && CATEGORY[gap.category]) || 'technical';
}

export function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?;])\s+|\n+/).filter((s) => s.trim());
}

const CLAUSE_START =
  "(?:i|i'm|i've|we|my|please|can you|could you|would you|add|remove|delete|drop|don'?t|do not|never|also|just)\\b";
const CLAUSE_BREAK = new RegExp(
  `\\s*(?:;|\\b(?:but|however|though|although|yet)\\b|,?\\s+and\\s+(?=${CLAUSE_START})|,\\s*(?=${CLAUSE_START}))\\s*`,
  'i',
);

/**
 * Sentences cut into clauses ("I don't have React but add Kafka" → two), so a negation only affects its own clause.
 * Lists ("Go, Rust and C") stay whole: a clause only starts at a pronoun or command verb.
 */
export function splitSentenceClauses(sentence: string): string[] {
  return sentence.split(CLAUSE_BREAK).filter((c) => c.trim());
}

export function splitClauses(text: string): string[] {
  return splitSentences(text).flatMap(splitSentenceClauses);
}

/** "don't add X", "never remove X", "I did not ask you to delete X": the user refuses the action. */
const NEGATED_VERB =
  /\b(?:don'?t|do not|never|not|no need to|stop)\s+(?:\w+\s+){0,4}?(?:add|remove|delete|drop)\w*\b/i;

/** Optional politeness / softeners before an imperative: "please", "can you", "I'd like to", "yes,". */
const LEAD =
  '^\\s*(?:(?:please|pls|kindly|hey|hi|ok|okay|yes|yeah|sure|so|also|just|and|then|now)[,\\s]+)*' +
  "(?:(?:can|could|would|will) you\\s+|i\\s+want\\s+(?:you\\s+)?to\\s+|i(?:'d| would) like\\s+(?:you\\s+)?to\\s+|let'?s\\s+|go ahead and\\s+)?" +
  '(?:please\\s+|just\\s+)?';
const ADD = new RegExp(`${LEAD}add\\s+(.+)$`, 'i');
const REMOVE = new RegExp(
  `${LEAD}(?:remove|delete|drop|take out|get rid of)\\s+(.+)$`,
  'i',
);
/** A question is only a command when it is a polite request ("can you add X?"), not "should I add X?". */
const POLITE_REQUEST =
  /^\s*(?:(?:please|hey|hi|ok|okay|so|and|also)[,\s]+)*(?:can|could|would|will) you\b/i;
/** "no wait", "actually no", "never mind": everything said before it is withdrawn. */
const RETRACTION =
  /\b(?:no,? wait|wait,? no|actually,? (?:no|don'?t|never ?mind)|never ?mind|scratch that|forget (?:it|that)|on second thought|ignore (?:that|this))\b/i;
/** "I have Kafka, add it" / "I know Go and Rust, add them": first person only, at the start of the sentence. */
const CLAIM_THEN_ADD =
  /^\s*(?:(?:yes|yeah|ok|okay|so|well|and|also|hi|hey)[,\s]+)*i(?:'ve| have| know| use| used)\s+(?:been using\s+)?(.+?)\s*[,;:\-–—]\s*(?:so\s+|pls\s+|please\s+)?(?:add|put)\s+(?:it|that|this|them)\b/i;

const NOT_A_SKILL =
  /^(?:a|an|the|to|and|or|of|in|on|it|them|that|this|these|those|all|every|everything|any|anything|some|more|rest|missing|skills?|keywords?|bullets?|certifications?|certificates?|achievements?|experiences?|roles?|jobs?|positions?|summary|projects?|education|degrees?|account|resume|cv|profile|conversation|chat|messages?|history)$/i;
const NOT_A_SKILL_START =
  /^(?:all|every|everything|any|anything|some|those|these|them|it|that|this|more|the (?:rest|missing|other)|missing|never|not|no|don'?t|i|i'm|i've|my|we|they|you)\b/i;
const NON_SKILL_ANYWHERE = /\b(?:certifications?|certificates?|bullets?)\b/i;
/** Words that make a "name" a phrase of prose ("value to the business", "Kafka to be competitive"). */
const PROSE_WORD =
  /\b(?:to|be|the|that|which|is|are|was|will|would|should|can|so|you|your|we|our|i|my|me|if|when|because|than|it)\b/i;
/** Multi-word "names" that start with a verb are sentences ("keep latency low"). */
const VERB_START =
  /^(?:keep|build|ensure|drive|own|lead|manage|work|use|help|make|maintain|improve|reduce|deliver|write|design|develop|create|support|collaborate|partner|mentor)\s+\S/i;
/** Hedges, filler and quantities that make a "name" ambiguous ("Kafka maybe", "Kafka or Rust", "10 years of Kafka"). */
const JUNK_WORD = /\b(?:maybe|lol|even|or|years?|senior|junior)\b|[…]|\.{3}/i;
const MAX_WORDS = 4;
/** Pasted job descriptions or long prose are never commands. */
const MAX_COMMAND_CHARS = 300;
const MAX_COMMAND_LINES = 3;

function cleanRest(rest: string): string {
  let out = rest
    .replace(/\s+as\s+(?:a\s+|my\s+)?skills?\b.*$/i, '')
    .replace(/\s+(?:so|because|since|which|but|then|if|when|though)\b.*$/i, '')
    .replace(
      /\s+(?:to|in|into|on|from)\s+(?:my|the)\s+(?:skills?(?:\s*list)?|skill\s*set|profile|resume|cv)\b.*$/i,
      '',
    );
  let previous: string;
  do {
    previous = out;
    out = out
      .replace(
        /[,\s]*\b(?:please|pls|for me|as well|too|also|instead|thanks|thank you)\s*[.!?]*$/i,
        '',
      )
      .replace(/[.!?,;:\s]+$/, '');
  } while (out !== previous);
  return out;
}

/** Set when a candidate name looked like prose: the whole message is then not treated as a command. */
interface ParseFlags {
  prose: boolean;
}

function splitNames(rest: string, flags: ParseFlags): string[] {
  return cleanRest(rest)
    .split(/\s*,\s*|\s*&\s*|\s+\+\s+|\s+and\s+/i)
    .map((s) => {
      let name = s.trim();
      while (/^(?:the|my|an?|skills?|only|just|and)\s+\S/i.test(name))
        name = name.replace(/^(?:the|my|an?|skills?|only|just|and)\s+/i, '');
      name = name.replace(/[.!?]+$/, '').trim();
      // "Kafka experience" / "Kafka skills" name the skill itself.
      return name.replace(/\s+(?:experience|skills?)$/i, '').trim();
    })
    .filter((n) => {
      if (!n) return false;
      if (
        n.length > 80 ||
        n.split(/\s+/).length > MAX_WORDS ||
        PROSE_WORD.test(n) ||
        VERB_START.test(n) ||
        JUNK_WORD.test(n)
      ) {
        flags.prose = true;
        return false;
      }
      return (
        !NOT_A_SKILL.test(n) &&
        !NOT_A_SKILL_START.test(n) &&
        !NON_SKILL_ANYWHERE.test(n)
      );
    });
}

/** "if/when/once/after I get the job": a promise about the future, not a claim. */
const CONDITIONAL = /\b(?:if|when|once|after|until|unless)\s+(?:i|we)\b/i;
/** "I haven't used it", "I don't actually know it": the user takes it back. */
const FIRST_PERSON_NEGATION =
  /\b(?:i|we)(?:'ve|'m|'d)?\s+(?:\w+\s+){0,2}?(?:don'?t|do not|haven'?t|have not|didn'?t|did not|never|can'?t|cannot|not|no)\b/i;
const JOKE = /\b(?:just kidding|kidding|jk|joking|j\/k)\b/i;
/** "Actually, just Redis" / "only Redis": narrows what was asked before. */
const NARROWING =
  /^\s*(?:(?:oh|ok|okay|no|so|well|hmm)[,\s]+)*(?:actually[,\s]+)?(?:just|only)\s+(?!kidding\b)(.+)$/i;

function isCommand(clause: string): boolean {
  return ADD.test(clause) || REMOVE.test(clause);
}

function intentsOfClause(raw: string, flags: ParseFlags): SkillIntent[] {
  const clause = raw.replace(/\b(?:don'?t|do not) forget to\b/gi, 'please');
  if (NEGATED_VERB.test(clause) || CONDITIONAL.test(clause)) return [];
  const remove = REMOVE.exec(clause);
  if (remove)
    return splitNames(remove[1]!, flags).map((name) => ({
      kind: 'remove',
      name,
    }));
  const add = ADD.exec(clause);
  if (add)
    return splitNames(add[1]!, flags).map((name) => ({ kind: 'add', name }));
  return [];
}

const GENERIC_OBJECT = /\b(?:it|that|them|this|those|these)\b/i;

/**
 * A later statement that withdraws what was asked earlier in the message; returns what is left, or null when the
 * clause is no retraction. Jokes and conditionals take everything back. A first-person negation takes back only the
 * skills it names, or everything when it is generic ("I haven't used it"); "I don't have React" leaves Kafka alone.
 */
function retract(clause: string, found: SkillIntent[]): SkillIntent[] | null {
  if (JOKE.test(clause)) return [];
  if (isCommand(clause)) return null;
  if (CONDITIONAL.test(clause)) return [];
  if (!FIRST_PERSON_NEGATION.test(clause)) return null;
  const corpus = clause.toLowerCase();
  const named = found.filter((i) => corpus.includes(i.name.toLowerCase()));
  if (named.length) return found.filter((i) => !named.includes(i));
  return GENERIC_OBJECT.test(clause) ? [] : null;
}

/** Folds one sentence into what was found so far, clause by clause, so later clauses can take earlier ones back. */
function applySentence(
  sentence: string,
  found: SkillIntent[],
  flags: ParseFlags,
): SkillIntent[] {
  const narrowed = NARROWING.exec(sentence);
  if (narrowed && !JOKE.test(sentence) && !isCommand(sentence)) {
    const keep = new Set(
      splitNames(narrowed[1]!, flags).map((n) => normalizeTerm(n)),
    );
    return found.filter((i) => keep.has(normalizeTerm(i.name)));
  }
  if (/\?\s*$/.test(sentence) && !POLITE_REQUEST.test(sentence)) {
    return retract(sentence, found) ?? found;
  }
  // Checked before clause splitting: "I have Kafka, add it" spans a clause break.
  const claimed = CLAIM_THEN_ADD.exec(sentence);
  if (claimed && !NEGATED_VERB.test(sentence))
    return [
      ...found,
      ...splitNames(claimed[1]!, flags).map((name) => ({
        kind: 'add' as const,
        name,
      })),
    ];
  let out = found;
  for (const clause of splitSentenceClauses(sentence)) {
    const left = retract(clause, out);
    out = left ?? [...out, ...intentsOfClause(clause, flags)];
  }
  return out;
}

/**
 * Explicit "add X" / "remove X" commands in one user message, conservatively: imperative clauses only, skill-like
 * names only, never bulk requests ("add all missing keywords"), questions ("should I add X?"), negations
 * ("don't add X"), retractions ("add X, actually no", "add X. I haven't used it", "add X if I get the job"),
 * hedged or ambiguous names ("X maybe", "X or Y"), bullet/certification requests, or pasted prose. Shared by the
 * service fallback, the guards and the fake runner. The truthfulness guards still decide every intent.
 */
export function parseSkillIntents(message: string): SkillIntent[] {
  const lines = message.split('\n').filter((l) => l.trim()).length;
  if (message.length > MAX_COMMAND_CHARS || lines >= MAX_COMMAND_LINES)
    return [];
  const flags: ParseFlags = { prose: false };
  let found: SkillIntent[] = [];
  for (const sentence of splitSentences(message)) {
    let rest = sentence;
    const retraction = RETRACTION.exec(rest);
    if (retraction) {
      found = [];
      rest = rest.slice(retraction.index + retraction[0].length);
    }
    if (rest.trim()) found = applySentence(rest, found, flags);
  }
  if (flags.prose) return [];
  const seen = new Set<string>();
  return found.filter((intent) => {
    const key = `${intent.kind}:${normalizeTerm(intent.name)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
