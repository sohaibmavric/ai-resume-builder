import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TextExtractor } from '../../uploads/text-extractor.js';
import { profileDraftSchema } from '../schemas/profile-draft.schema.js';
import { fakeParseResume, parseYearMonth } from './resume-parser.fake.js';

const fixtures = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'resumes',
);

describe('parseYearMonth', () => {
  it.each([
    ['Mar 2021', '2021-03'],
    ['September 2019', '2019-09'],
    ['03/2021', '2021-03'],
    ['2021-03', '2021-03'],
    ['2021', '2021'],
    ['soon', null],
  ])('%s → %s', (input, expected) => {
    expect(parseYearMonth(input)).toBe(expected);
  });
});

describe('fakeParseResume', () => {
  it.each(['sample-swe.txt', 'sample-swe.pdf', 'sample-swe.docx'])(
    'parses the fixture resume from %s',
    async (file) => {
      const raw = await readFile(join(fixtures, file));
      const text = file.endsWith('.txt')
        ? raw.toString('utf8')
        : (await new TextExtractor().extract(raw)).text;
      const draft = profileDraftSchema.parse(fakeParseResume(text));

      expect(draft.contact.fullName?.value).toBe('Jordan Rivera');
      expect(draft.contact.email?.value).toBe('jordan.rivera@example.com');
      expect(draft.headline?.value).toBe('Senior Backend Engineer');
      expect(draft.contact.links.map((l) => l.label)).toEqual([
        'LinkedIn',
        'GitHub',
      ]);
      expect(draft.summaries[0]).toMatch(/^Backend engineer with 8 years/);

      expect(draft.experiences).toHaveLength(2);
      expect(draft.experiences[0]).toMatchObject({
        title: { value: 'Senior Backend Engineer' },
        company: { value: 'Acme Cloud' },
        location: 'San Francisco, CA',
        startDate: { value: '2021-03' },
        endDate: null,
        isCurrent: true,
      });
      expect(draft.experiences[0]!.bullets).toHaveLength(3);
      expect(draft.experiences[1]).toMatchObject({
        startDate: { value: '2017-06' },
        endDate: { value: '2021-02' },
        isCurrent: false,
      });

      expect(draft.educations[0]).toMatchObject({
        institution: { value: 'University of California, Berkeley' },
        degree: 'BSc',
      });
      expect(draft.skills.map((s) => s.name)).toEqual(
        expect.arrayContaining([
          'TypeScript',
          'Go',
          'PostgreSQL',
          'Kubernetes',
          'Mentoring',
        ]),
      );
      expect(draft.skills.find((s) => s.name === 'Docker')?.category).toBe(
        'tool',
      );
      expect(draft.skills.find((s) => s.name === 'Mentoring')?.category).toBe(
        'soft',
      );
      expect(draft.certifications[0]).toMatchObject({
        issuer: 'Amazon Web Services',
        issueDate: '2022',
      });
      expect(draft.projects[0]).toMatchObject({
        name: 'OpenTrace',
        url: 'https://github.com/jrivera/opentrace',
      });
    },
  );

  it('never invents data for an empty document', () => {
    const draft = fakeParseResume('');
    expect(draft.experiences).toEqual([]);
    expect(draft.contact.fullName).toBeNull();
  });
});
