import { Injectable } from '@nestjs/common';
import type {
  DesignSettings,
  ResumeContent,
} from '../schemas/resume-content.schema.js';
import {
  PdfRenderer,
  type PdfMetadata,
  type RenderedPdf,
} from '../../rendering/pdf/pdf-renderer.js';
import { TemplateRenderer } from '../../rendering/template-renderer.js';

export interface FitResult {
  content: ResumeContent;
  design: DesignSettings;
  pdf: RenderedPdf;
  html: string;
}

const MIN_FONT_PT = 10;
const MIN_MARGIN_IN = 0.5;
const MIN_LINE_HEIGHT = 1.15;
/** Incremental tighten+render passes before the one final "everything at once" render (worst case 1 + 6 + 1 renders). */
const MAX_PASSES = 6;

/**
 * Renders, counts pages, and tightens the layout until the resume fits the target (FR-063): font size down to 10pt,
 * margins down to 0.5in, line height down to 1.15. The page target is SOFT: if it still does not fit, the resume runs
 * to more pages (the caller reports pageCount > targetPages). Content is never removed to fit.
 */
@Injectable()
export class PageFitService {
  constructor(
    private readonly renderer: TemplateRenderer,
    private readonly pdf: PdfRenderer,
  ) {}

  async fit(
    input: ResumeContent,
    inputDesign: DesignSettings,
    targetPages: number,
    metadata: PdfMetadata,
  ): Promise<FitResult> {
    const content: ResumeContent = structuredClone(input);
    const design: DesignSettings = { ...inputDesign };
    let html = this.renderer.render(content, design, { title: metadata.title });
    let pdf = await this.pdf.render(html, metadata);

    // A big overrun (2+ pages over) cannot be rescued by small steps: go straight to the tightest layout, one render.
    if (pdf.pageCount - targetPages >= 2) {
      while (this.tighten(design));
      return this.rerender(content, design, metadata);
    }
    for (
      let pass = 0;
      pass < MAX_PASSES && pdf.pageCount > targetPages;
      pass += 1
    ) {
      if (!this.tighten(design)) return { content, design, pdf, html };
      html = this.renderer.render(content, design, { title: metadata.title });
      pdf = await this.pdf.render(html, metadata);
    }
    if (pdf.pageCount > targetPages && this.tighten(design)) {
      while (this.tighten(design));
      return this.rerender(content, design, metadata);
    }
    return { content, design, pdf, html };
  }

  private async rerender(content: ResumeContent, design: DesignSettings, metadata: PdfMetadata): Promise<FitResult> {
    const html = this.renderer.render(content, design, { title: metadata.title });
    return { content, design, pdf: await this.pdf.render(html, metadata), html };
  }

  /** Renders without changing anything (user-edited content is never changed). */
  async renderOnly(content: ResumeContent, design: DesignSettings, metadata: PdfMetadata): Promise<FitResult> {
    const html = this.renderer.render(content, design, { title: metadata.title });
    return { content, design, pdf: await this.pdf.render(html, metadata), html };
  }

  /** One layout-only tightening step; false when the design is at its limits. Content is never touched. */
  private tighten(design: DesignSettings): boolean {
    if (design.fontSizePt > MIN_FONT_PT) {
      design.fontSizePt = Math.max(MIN_FONT_PT, design.fontSizePt - 0.5);
      return true;
    }
    if (design.marginsIn > MIN_MARGIN_IN) {
      design.marginsIn = Math.max(
        MIN_MARGIN_IN,
        Math.round((design.marginsIn - 0.1) * 10) / 10,
      );
      return true;
    }
    if (design.lineHeight > MIN_LINE_HEIGHT) {
      design.lineHeight = Math.max(
        MIN_LINE_HEIGHT,
        Math.round((design.lineHeight - 0.05) * 100) / 100,
      );
      return true;
    }
    return false;
  }
}
