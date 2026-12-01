import type { ResumeContent } from '../schemas/resume-content.schema.js';
import type { PdfRenderer } from '../../rendering/pdf/pdf-renderer.js';
import type { TemplateRenderer } from '../../rendering/template-renderer.js';
import { resolveDesign } from '../../rendering/template-renderer.js';
import { PageFitService } from './page-fit.service.js';

const content = { header: { fullName: 'A' }, summary: null, sections: [], omitted: [] } as unknown as ResumeContent;
const metadata = { title: 't', author: 'a', subject: 's', keywords: [] };

function service(pagesFor: (fontSizePt: number) => number) {
  let renders = 0;
  const renderer = { render: (_c: unknown, d: { fontSizePt: number }) => String(d.fontSizePt) } as unknown as TemplateRenderer;
  const pdf = {
    render: async (html: string) => {
      renders += 1;
      return { buffer: Buffer.alloc(0), pageCount: pagesFor(Number(html)) };
    },
  } as unknown as PdfRenderer;
  return { fit: new PageFitService(renderer, pdf), renders: () => renders };
}

describe('PageFitService', () => {
  it('goes straight to the tightest layout for a big overrun (2 renders) and never changes content', async () => {
    const { fit, renders } = service(() => 5);
    const result = await fit.fit(content, resolveDesign({}), 1, metadata);
    expect(renders()).toBe(2);
    expect(result.design).toMatchObject({ fontSizePt: 10, marginsIn: 0.5, lineHeight: 1.15 });
    expect(result.pdf.pageCount).toBe(5);
    expect(result.content).toEqual(content);
  });

  it('caps renders when one page over cannot be fixed', async () => {
    const { fit, renders } = service(() => 2);
    await fit.fit(content, resolveDesign({}), 1, metadata);
    expect(renders()).toBeLessThanOrEqual(8);
  });

  it('stops tightening as soon as it fits', async () => {
    const { fit, renders } = service((font) => (font <= 10.5 ? 1 : 2));
    const result = await fit.fit(content, resolveDesign({ fontSizePt: 11 }), 1, metadata);
    expect(result.pdf.pageCount).toBe(1);
    expect(renders()).toBe(2);
  });
});
