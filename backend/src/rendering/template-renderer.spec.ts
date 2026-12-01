import { SAMPLE_CONTENT } from '../../test/fixtures/content/sample-content.js';
import { resumeFilename } from './pdf/pdf-renderer.js';
import {
  formatRange,
  resolveDesign,
  TemplateRenderer,
} from './template-renderer.js';

describe('TemplateRenderer', () => {
  const renderer = new TemplateRenderer();

  it('escapes every piece of user content (no HTML injection into the PDF/preview)', () => {
    const html = renderer.render({
      ...SAMPLE_CONTENT,
      header: {
        ...SAMPLE_CONTENT.header,
        fullName: '<script>alert(1)</script>',
        headline: '"><img src=x onerror=alert(1)>',
      },
    });
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('orders sections by the design and keeps unknown sections at the end', () => {
    const html = renderer.render(SAMPLE_CONTENT, {
      sectionOrder: ['skills', 'experience'],
    });
    const pos = (s: string) => html.indexOf(`<h2>${s}</h2>`);
    expect(pos('Skills')).toBeLessThan(pos('Experience'));
    expect(pos('Experience')).toBeLessThan(pos('Summary'));
  });

  it('applies theme, font, size and margins; never loads anything remote', () => {
    const html = renderer.render(SAMPLE_CONTENT, {
      themeId: 'emerald',
      fontId: 'tinos',
      fontSizePt: 11,
      marginsIn: 0.5,
      pageSize: 'a4',
    });
    expect(html).toContain('--accent:#047857');
    expect(html).toContain("font-family:'Tinos'");
    expect(html).toContain('--fs:11pt');
    expect(html).toContain('@page{size:A4;margin:0.5in}');
    expect(html).not.toMatch(/https?:\/\/fonts\./);
  });

  it('omits bullets of condensed roles', () => {
    const content = structuredClone(SAMPLE_CONTENT);
    const exp = content.sections[0]!;
    if (exp.kind === 'experience') exp.items[1]!.condensed = true;
    const html = renderer.render(content);
    expect(html).toContain('Brightwave');
    expect(html).not.toContain('billing pipeline');
  });
});

describe('resolveDesign', () => {
  it('falls back for unknown ids and clamps numbers', () => {
    expect(
      resolveDesign({
        templateId: 'nope',
        fontId: 'comic-sans',
        fontSizePt: 30,
        marginsIn: 0,
      }),
    ).toMatchObject({
      templateId: 'classic',
      fontId: 'arimo',
      fontSizePt: 12,
      marginsIn: 0.5,
    });
  });
});

describe('formatRange', () => {
  it.each([
    ['2021-03-01', null, true, 'month', 'Mar 2021 – Present'],
    ['2017-06-01', '2021-02-01', false, 'month', 'Jun 2017 – Feb 2021'],
    ['2015-01-01', '2016-01-01', false, 'year', '2015 – 2016'],
  ] as const)('%s → %s', (start, end, current, precision, expected) => {
    expect(formatRange(start, end, current, precision)).toBe(expected);
  });
});

describe('resumeFilename', () => {
  it('builds Firstname_Lastname_Company_Role.pdf, sanitized', () => {
    expect(
      resumeFilename('Jordan Rivera', 'Acme Cloud', 'Senior Backend Engineer'),
    ).toBe('Jordan_Rivera_Acme_Cloud_Senior_Backend_Engineer.pdf');
    expect(resumeFilename('José Ramírez', 'Café/Co', null)).toBe(
      'Jose_Ramirez_Cafe_Co.pdf',
    );
    expect(resumeFilename(null, null, null)).toBe('Resume.pdf');
  });
});
