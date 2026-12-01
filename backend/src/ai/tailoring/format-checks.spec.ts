import type { ResumeContent } from '../schemas/resume-content.schema.js';
import { runFormatChecks } from './format-checks.js';

const content = (text: string): ResumeContent => ({
  header: { fullName: 'Jordan Rivera', headline: null, email: 'j@example.com', phone: null, location: null, links: [] },
  summary: null,
  sections: [
    {
      kind: 'experience',
      key: 'experience',
      title: 'Experience',
      locked: false,
      items: [
        {
          entryId: 'e1',
          company: 'Acme',
          title: 'Engineer',
          location: null,
          startDate: '2020-01',
          endDate: null,
          isCurrent: true,
          condensed: false,
          bullets: [{ id: 'b1', text, original: text, sourceBulletIds: [], status: 'original', keywordsUsed: [], locked: false }],
        },
      ],
    },
  ] as unknown as ResumeContent['sections'],
  omitted: [],
});

const check = (text: string, pdfText: string) =>
  runFormatChecks({ content: content(text), templateAtsSafe: true, pdfText, pageCount: 1, targetPages: 1 }).find(
    (c) => c.id === 'text_extractable',
  )!;

describe('text_extractable', () => {
  const pdfPrefix = 'Jordan Rivera j@example.com ';

  it('passes when a hyphenated word wraps at the line end (extracted with a space)', () => {
    expect(check('Built an event-driven billing pipeline', `${pdfPrefix}Built an event- driven billing pipeline`).passed).toBe(true);
  });

  it('passes for ligature code points in the profile text', () => {
    expect(check('Shipped ﬁnancial ﬂows', `${pdfPrefix}Shipped financial flows`).passed).toBe(true);
  });

  it('still detects broken letter spacing and a missing space', () => {
    expect(check('Built software', `${pdfPrefix}Built S o f t w a r e`).passed).toBe(false);
    expect(check('Built an event-driven pipeline', `${pdfPrefix}Built an event-driven pipeline`).passed).toBe(true);
    expect(check('Led two teams', `${pdfPrefix}Led twoteams`).passed).toBe(false);
  });

  it('names the missing item when text really is absent', () => {
    const result = check('A bullet that never made it into the document at all', pdfPrefix);
    expect(result.passed).toBe(false);
    expect(result.message).toContain('A bullet that never made it');
  });
});
