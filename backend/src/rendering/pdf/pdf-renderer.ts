import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { chromium, type Browser } from 'playwright';

export interface PdfMetadata {
  title: string;
  author: string;
  subject?: string;
  keywords?: string[];
}

export interface RenderedPdf {
  buffer: Buffer;
  pageCount: number;
}

/** Port: HTML document → PDF bytes (Constitution V). */
export abstract class PdfRenderer {
  abstract render(html: string, metadata: PdfMetadata): Promise<RenderedPdf>;
}

/**
 * Chromium print-to-PDF: real text layer with embedded font subsets and ToUnicode maps (extractable text).
 * One browser per process, one page per render. Metadata is written with pdf-lib afterwards.
 */
@Injectable()
export class PlaywrightPdfRenderer
  extends PdfRenderer
  implements OnModuleDestroy
{
  private readonly logger = new Logger(PlaywrightPdfRenderer.name);
  private browser: Promise<Browser> | null = null;

  async render(html: string, metadata: PdfMetadata): Promise<RenderedPdf> {
    const browser = await this.getBrowser();
    // The HTML contains no scripts (all content is escaped); JS stays on only for document.fonts.ready.
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      // Fully offline: fonts are inlined, and any other request is refused.
      await page.route('**/*', (route) =>
        route.request().url().startsWith('data:')
          ? route.continue()
          : route.abort(),
      );
      await page.setContent(html, { waitUntil: 'load' });
      // Webfonts are inlined; wait until they are applied so text is measured and embedded with the right face.
      await page.evaluate('document.fonts.ready.then(() => true)');
      const raw = await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
        tagged: true,
        outline: false,
      });
      return await this.withMetadata(raw, metadata);
    } finally {
      await context.close();
    }
  }

  async onModuleDestroy(): Promise<void> {
    const browser = await this.browser?.catch(() => null);
    await browser?.close();
    this.browser = null;
  }

  private getBrowser(): Promise<Browser> {
    if (!this.browser) {
      this.browser = chromium
        .launch({ args: ['--disable-dev-shm-usage'] })
        .catch((error: unknown) => {
          this.browser = null;
          this.logger.error(
            'Failed to launch Chromium. Run `npx playwright install chromium`.',
          );
          throw error;
        });
    }
    return this.browser;
  }

  private async withMetadata(
    raw: Buffer,
    metadata: PdfMetadata,
  ): Promise<RenderedPdf> {
    const doc = await PDFDocument.load(raw, { updateMetadata: false });
    doc.setTitle(metadata.title, { showInWindowTitleBar: true });
    doc.setAuthor(metadata.author);
    if (metadata.subject) doc.setSubject(metadata.subject);
    if (metadata.keywords?.length)
      doc.setKeywords(metadata.keywords.slice(0, 40));
    doc.setCreator('ResumeForge');
    doc.setProducer('ResumeForge (Chromium + pdf-lib)');
    doc.setLanguage('en');
    const now = new Date();
    doc.setCreationDate(now);
    doc.setModificationDate(now);
    return {
      buffer: Buffer.from(await doc.save()),
      pageCount: doc.getPageCount(),
    };
  }
}

/** "Jordan Rivera" + "Acme Cloud" + "Senior Engineer" → Jordan_Rivera_Acme_Cloud_Senior_Engineer.pdf (FR-062). */
export function resumeFilename(
  fullName: string | null,
  company: string | null,
  role: string | null,
): string {
  const part = (v: string | null) =>
    (v ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  const name = [part(fullName), part(company), part(role)]
    .filter(Boolean)
    .join('_')
    .slice(0, 120);
  return `${name || 'Resume'}.pdf`;
}
