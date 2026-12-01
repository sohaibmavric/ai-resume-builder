import { SYNONYMS } from './synonyms.js';

/**
 * Term normalization shared by MatchScoreService and FabricationGuardrail.
 * Keeps symbols that carry meaning in tech terms (c++, c#, .net, node.js, ci/cd).
 */
export function normalizeText(value: string): string {
  return (
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/[–—]/g, '-')
      // Drop characters that never belong to a term; keep letters, digits, + # . / - and spaces.
      .replace(/[^\p{L}\p{N}+#./\s-]/gu, ' ')
      // A trailing dot/slash/hyphen is punctuation, not part of the term ("python." / "react,").
      .replace(/(?<=\S)[./-]+(?=\s|$)/g, ' ')
      // A leading dot is kept only for .net-style terms.
      .replace(/(^|\s)\.(?![\p{L}])/gu, '$1')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Canonical form of a single term: normalized, hyphens as spaces, synonym-mapped. */
export function normalizeTerm(term: string): string {
  const base = normalizeText(term);
  const direct = SYNONYMS[base];
  if (direct) return direct;
  const spaced = base.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  return SYNONYMS[spaced] ?? spaced;
}

/**
 * Text prepared for term lookup: normalized, hyphens as spaces, and every synonym rewritten to its canonical
 * form, padded with spaces so `containsTerm` can match whole words with a simple `includes`.
 */
export function prepareCorpus(text: string): string {
  let corpus = ` ${normalizeText(text).replace(/-/g, ' ').replace(/\s+/g, ' ')} `;
  // Longest variants first so "google cloud platform" wins over "google cloud".
  const variants = Object.keys(SYNONYMS).sort((a, b) => b.length - a.length);
  for (const variant of variants) {
    const canonical = SYNONYMS[variant]!;
    if (variant === canonical) continue;
    const needle = ` ${variant} `;
    if (corpus.includes(needle))
      corpus = corpus.split(needle).join(` ${canonical} `);
  }
  return corpus;
}

/** Whole-word match of a (normalized) term inside a prepared corpus. */
export function containsTerm(preparedCorpus: string, term: string): boolean {
  const canonical = normalizeTerm(term);
  if (!canonical) return false;
  return preparedCorpus.includes(` ${canonical} `);
}
