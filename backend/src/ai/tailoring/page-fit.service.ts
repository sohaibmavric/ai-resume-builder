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
const MAX_PASSES = 12;

/**
 * Renders, counts pages, and shrinks until the resume fits the target (FR-063): first typography (font size down to
 * 10pt, margins down to 0.5in), then the least relevant bullets, then condenses older roles, then drops least relevant
 * projects. Everything removed is recorded in `content.omitted` so the user sees it.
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
    relevance: Map<string, number>,
    metadata: PdfMetadata,
  ): Promise<FitResult> {
    const content: ResumeContent = structuredClone(input);
    const design: DesignSettings = { ...inputDesign };
    let html = this.renderer.render(content, design, { title: metadata.title });
    let pdf = await this.pdf.render(html, metadata);

    for (
      let pass = 0;
      pass < MAX_PASSES && pdf.pageCount > targetPages;
      pass += 1
    ) {
      if (!this.shrink(content, design, relevance)) break;
      html = this.renderer.render(content, design, { title: metadata.title });
      pdf = await this.pdf.render(html, metadata);
    }
    return { content, design, pdf, html };
  }

  /** Renders without changing anything (user-edited content is never trimmed). */
  async renderOnly(content: ResumeContent, design: DesignSettings, metadata: PdfMetadata): Promise<FitResult> {
    const html = this.renderer.render(content, design, { title: metadata.title });
    return { content, design, pdf: await this.pdf.render(html, metadata), html };
  }

  /** One shrinking step; false when nothing more can be removed. */
  private shrink(
    content: ResumeContent,
    design: DesignSettings,
    relevance: Map<string, number>,
  ): boolean {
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
    const experience = content.sections.find((s) => s.kind === 'experience');
    if (experience?.kind === 'experience') {
      const items = experience.items.filter((i) => !i.condensed);
      // Least relevant role (older wins ties) that still has more than 2 unlocked bullets: drop its last bullet.
      const trimmable = [...items]
        .reverse()
        .filter((i) => i.bullets.filter((b) => !b.locked).length > 2)
        .sort(
          (x, y) =>
            (relevance.get(x.entryId) ?? 0) - (relevance.get(y.entryId) ?? 0),
        )[0];
      if (trimmable) {
        const index = trimmable.bullets.map((b) => b.locked).lastIndexOf(false);
        const [removed] = trimmable.bullets.splice(index, 1);
        content.omitted.push({
          path: `experience.${trimmable.entryId}`,
          label: removed!.text.slice(0, 80),
          reason: 'page_fit',
        });
        return true;
      }
      // Condense the oldest role beyond the first two.
      // Never hide locked bullets by condensing their role.
      const condensable = items.slice(2).filter((i) => !i.bullets.some((b) => b.locked)).at(-1);
      if (condensable) {
        condensable.condensed = true;
        content.omitted.push({
          path: `experience.${condensable.entryId}`,
          label: `Bullets of ${condensable.title}, ${condensable.company}`,
          reason: 'page_fit',
        });
        return true;
      }
    }
    const projects = content.sections.find((s) => s.kind === 'projects');
    if (projects?.kind === 'projects' && projects.items.length) {
      const removed = projects.items.pop()!;
      content.omitted.push({
        path: `projects.${removed.entryId}`,
        label: removed.name,
        reason: 'page_fit',
      });
      if (!projects.items.length)
        content.sections = content.sections.filter((s) => s !== projects);
      return true;
    }
    return false;
  }
}
