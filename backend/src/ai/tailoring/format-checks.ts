import type { ResumeContent } from '../schemas/resume-content.schema.js';
import type { AtsCheck } from '../../resumes/entities.js';
import { STANDARD_TITLES } from './content-assembler.js';

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

export interface FormatCheckInput {
  content: ResumeContent;
  templateAtsSafe: boolean;
  pdfText: string;
  pageCount: number;
  targetPages: number;
}

/** Deterministic ATS format checks on the actual exported PDF (resume-ats-optimizer checklist; FR-034). */
export function runFormatChecks({
  content,
  templateAtsSafe,
  pdfText,
  pageCount,
  targetPages,
}: FormatCheckInput): AtsCheck[] {
  const text = squash(pdfText);
  const allBullets = content.sections.flatMap((s) =>
    s.kind === 'experience'
      ? s.items.flatMap((i) => (i.condensed ? [] : i.bullets))
      : s.kind === 'projects'
        ? s.items.flatMap((i) => i.bullets)
        : [],
  );
  const missingText = [
    content.header.fullName,
    ...allBullets.map((b) => b.text),
  ].filter((t) => t && !text.includes(squash(t)));
  const nonStandard = content.sections
    .filter(
      (s) => !STANDARD_TITLES.has(s.title) && !s.key.startsWith('custom:'),
    )
    .map((s) => s.title);
  const contact = [content.header.email, content.header.phone].filter(
    (v): v is string => !!v,
  );
  const longBullets = allBullets.filter((b) => b.text.split(/\s+/).length > 40);
  const badDates = content.sections.flatMap((s) =>
    s.kind === 'experience'
      ? s.items.filter(
          (i) =>
            !i.startDate ||
            (!i.isCurrent && (!i.endDate || i.endDate < i.startDate)),
        )
      : [],
  );

  return [
    {
      id: 'ats_template',
      passed: templateAtsSafe,
      message: templateAtsSafe
        ? 'Single-column ATS-safe template'
        : 'This template is designed for humans; use an ATS-safe template for online applications',
    },
    {
      id: 'text_extractable',
      passed: missingText.length === 0,
      message:
        missingText.length === 0
          ? 'All text is selectable and extracts in order'
          : `${missingText.length} item(s) could not be extracted from the PDF`,
    },
    {
      id: 'standard_headings',
      passed: nonStandard.length === 0,
      message:
        nonStandard.length === 0
          ? 'Standard section headings'
          : `Non-standard headings: ${nonStandard.join(', ')}`,
    },
    {
      id: 'contact_in_body',
      passed:
        contact.length > 0 && contact.every((c) => text.includes(squash(c))),
      message:
        contact.length > 0
          ? 'Contact details are in the document body'
          : 'Add an email or phone number to your profile',
    },
    {
      id: 'page_length',
      passed: pageCount <= targetPages,
      message:
        pageCount <= targetPages
          ? `Fits on ${targetPages} page${targetPages > 1 ? 's' : ''}`
          : `Runs to ${pageCount} pages (target ${targetPages})`,
    },
    {
      id: 'dates_consistent',
      passed: badDates.length === 0,
      message:
        badDates.length === 0
          ? 'Consistent date format and order'
          : 'Some roles have missing or out-of-order dates',
    },
    {
      id: 'bullet_length',
      passed: longBullets.length === 0,
      message:
        longBullets.length === 0
          ? 'Bullets are concise'
          : `${longBullets.length} bullet(s) exceed 40 words`,
    },
  ];
}

export function overallAtsScore(
  keywordScore: number,
  checks: AtsCheck[],
): number {
  const formatScore = checks.length
    ? (100 * checks.filter((c) => c.passed).length) / checks.length
    : 100;
  return Math.round(0.7 * keywordScore + 0.3 * formatScore);
}
