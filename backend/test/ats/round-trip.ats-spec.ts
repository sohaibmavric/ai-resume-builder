import { PDFDocument } from 'pdf-lib';
import {
  DEFAULT_DESIGN,
  FONTS,
  TEMPLATES,
  THEMES,
} from '../../src/rendering/catalog.js';
import { PlaywrightPdfRenderer } from '../../src/rendering/pdf/pdf-renderer.js';
import { TemplateRenderer } from '../../src/rendering/template-renderer.js';
import { loadPdfText } from '../../src/uploads/text-extractor.js';
import {
  EXPECTED_IN_ORDER,
  SAMPLE_CONTENT,
} from '../fixtures/content/sample-content.js';

/**
 * Constitution II / SC-003: every ATS-safe template × theme × font must produce a PDF whose extracted text contains
 * every heading, name, date, contact field and bullet, in reading order.
 * Default run: every template × every font (one theme). TEST_ATS_FULL=1: all 5 × 8 × 8 = 320 combinations.
 */
const full = process.env.TEST_ATS_FULL === '1';
const atsTemplates = TEMPLATES.filter((t) => t.atsSafe);
const themes = full ? THEMES : [THEMES[0]!];

const combos = atsTemplates.flatMap((template) =>
  themes.flatMap((theme) =>
    FONTS.map((font) => ({
      template: template.id,
      theme: theme.id,
      font: font.id,
    })),
  ),
);

/** Normalizes whitespace (PDF extraction splits/joins lines) so order checks are layout-independent. */
const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

describe('ATS round-trip (render → PDF → extract text)', () => {
  const renderer = new TemplateRenderer();
  const pdf = new PlaywrightPdfRenderer();

  afterAll(async () => {
    await pdf.onModuleDestroy();
  });

  it.each(combos)(
    '$template / $theme / $font',
    async ({ template, theme, font }) => {
      const html = renderer.render(SAMPLE_CONTENT, {
        ...DEFAULT_DESIGN,
        templateId: template,
        themeId: theme,
        fontId: font,
      });
      const { buffer, pageCount } = await pdf.render(html, {
        title: 'José Ramírez-Łukasz – Senior Backend Engineer',
        author: 'José Ramírez-Łukasz',
        keywords: ['TypeScript', 'Kubernetes'],
      });

      expect(pageCount).toBeGreaterThanOrEqual(1);
      const text = squash(await loadPdfText(new Uint8Array(buffer)));
      let cursor = 0;
      for (const expected of EXPECTED_IN_ORDER) {
        const at = text.indexOf(squash(expected), cursor);
        if (at === -1) {
          throw new Error(
            `"${expected}" not found in order after position ${cursor}.\nExtracted: ${text.slice(Math.max(0, cursor - 80), cursor + 200)}`,
          );
        }
        cursor = at + squash(expected).length;
      }

      const doc = await PDFDocument.load(buffer);
      expect(doc.getTitle()).toBe(
        'José Ramírez-Łukasz – Senior Backend Engineer',
      );
      expect(doc.getAuthor()).toBe('José Ramírez-Łukasz');
      expect(doc.getKeywords()).toContain('Kubernetes');
    },
  );
});

describe('Designed (creative) template', () => {
  const renderer = new TemplateRenderer();
  const pdf = new PlaywrightPdfRenderer();
  afterAll(() => pdf.onModuleDestroy());

  it('still has a real text layer: every item is extractable (order not guaranteed in two columns)', async () => {
    const html = renderer.render(SAMPLE_CONTENT, { ...DEFAULT_DESIGN, templateId: 'creative' });
    expect(html).toContain('r-columns');
    const { buffer } = await pdf.render(html, { title: 't', author: 'a' });
    const text = squash(await loadPdfText(new Uint8Array(buffer)));
    for (const expected of EXPECTED_IN_ORDER) expect(text).toContain(squash(expected));
  });
});
