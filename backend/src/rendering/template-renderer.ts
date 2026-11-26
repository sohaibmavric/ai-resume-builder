import { Injectable } from '@nestjs/common';
import type {
  DesignSettings,
  ResumeContent,
  ResumeSection,
} from '../ai/schemas/resume-content.schema.js';
import {
  DEFAULT_DESIGN,
  findFont,
  findTemplate,
  findTheme,
} from './catalog.js';
import { fontFaceCss } from './fonts.js';
import { templateCss } from './template-styles.js';

/** Sections the creative template places in its sidebar. */
const SIDEBAR_KEYS = new Set(['skills', 'education', 'certifications', 'awards']);

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** "2021-03-01" → "Mar 2021" (or "2021" for year precision). One consistent format across the document. */
export function formatDate(
  date: string | null,
  precision: 'month' | 'year' = 'month',
): string {
  if (!date) return '';
  const [y, m] = date.split('-');
  if (precision === 'year' || !m) return y ?? '';
  return `${MONTHS[Number(m) - 1] ?? ''} ${y}`.trim();
}

export function formatRange(
  start: string | null,
  end: string | null,
  current: boolean,
  precision: 'month' | 'year' = 'month',
): string {
  const from = formatDate(start, precision);
  const to = current ? 'Present' : formatDate(end, precision);
  return from && to ? `${from} – ${to}` : from || to;
}

function displayUrl(url: string): string {
  return url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');
}

/** Resolves unknown ids and clamps values so a stored design never breaks rendering. */
export function resolveDesign(
  design: Partial<DesignSettings> | undefined,
): DesignSettings {
  const d = { ...DEFAULT_DESIGN, ...design };
  return {
    ...d,
    templateId: findTemplate(d.templateId)
      ? d.templateId
      : DEFAULT_DESIGN.templateId,
    themeId: findTheme(d.themeId) ? d.themeId : DEFAULT_DESIGN.themeId,
    fontId: findFont(d.fontId) ? d.fontId : DEFAULT_DESIGN.fontId,
    fontSizePt: Math.min(12, Math.max(9, d.fontSizePt)),
    marginsIn: Math.min(1, Math.max(0.5, d.marginsIn)),
    lineHeight: Math.min(1.5, Math.max(1.1, d.lineHeight)),
  };
}

/** Sections in the design's order; sections it doesn't mention keep their content order at the end. */
function orderedSections(
  content: ResumeContent,
  order: string[],
): Array<ResumeSection | { kind: 'summary'; key: 'summary' }> {
  const blocks: Array<ResumeSection | { kind: 'summary'; key: 'summary' }> = [
    ...(content.summary
      ? [{ kind: 'summary' as const, key: 'summary' as const }]
      : []),
    ...content.sections,
  ];
  const rank = (key: string) => {
    const i = order.indexOf(key);
    return i === -1 ? order.length + blocks.findIndex((b) => b.key === key) : i;
  };
  return [...blocks].sort((a, b) => rank(a.key) - rank(b.key));
}

/**
 * ResumeContent + DesignSettings → a complete, self-contained HTML document. The same HTML feeds the live preview
 * and the PDF, so the preview is exactly what gets exported (FR-052).
 */
@Injectable()
export class TemplateRenderer {
  render(
    content: ResumeContent,
    designInput?: Partial<DesignSettings>,
    meta: { title?: string } = {},
  ): string {
    const design = resolveDesign(designInput);
    const theme = findTheme(design.themeId)!;
    const font = findFont(design.fontId)!;
    const h = content.header;

    const contact = [
      h.email,
      h.phone,
      h.location,
      ...h.links.map((l) => displayUrl(l.url)),
    ].filter((v): v is string => !!v);

    const blocks = orderedSections(content, design.sectionOrder);
    const html = (list: typeof blocks) =>
      list
        .map((block) =>
          block.kind === 'summary'
            ? this.summary(content)
            : this.section(block),
        )
        .join('\n');
    // The designed template uses two columns. Main content stays first in the DOM so text extraction still reads
    // experience before the sidebar; it is labelled "not ATS-optimized" in the catalog regardless.
    const body =
      design.templateId === 'creative'
        ? `<div class="r-columns"><div class="r-main">${html(blocks.filter((b) => !SIDEBAR_KEYS.has(b.key)))}</div><aside class="r-side">${html(
            blocks.filter((b) => SIDEBAR_KEYS.has(b.key)),
          )}</aside></div>`
        : html(blocks);

    const css = `
${fontFaceCss(font)}
@page{size:${design.pageSize === 'a4' ? 'A4' : 'Letter'};margin:${design.marginsIn}in}
:root{--accent:${theme.accent};--accent-muted:${theme.accentMuted};--font:'${font.family}';--fs:${design.fontSizePt}pt;--lh:${design.lineHeight}}
${templateCss(design.templateId)}`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(meta.title ?? `${h.fullName} – Resume`)}</title>
<style>${css}</style>
</head>
<body class="tpl-${design.templateId}">
<main class="resume">
<header class="r-header">
<h1 class="r-name">${escapeHtml(h.fullName)}</h1>
${h.headline ? `<p class="r-headline">${escapeHtml(h.headline)}</p>` : ''}
${contact.length ? `<p class="r-contact">${contact.map(escapeHtml).join(' | ')}</p>` : ''}
</header>
${body}
</main>
</body>
</html>`;
  }

  private summary(content: ResumeContent): string {
    if (!content.summary) return '';
    return `<section class="r-section r-section-summary"><h2>Summary</h2><p class="r-summary">${escapeHtml(content.summary.text)}</p></section>`;
  }

  private section(section: ResumeSection): string {
    const title = `<h2>${escapeHtml(section.title)}</h2>`;
    const cls = `r-section r-section-${escapeHtml(section.key.replace(/[^a-z0-9-]/gi, '-'))}`;
    switch (section.kind) {
      case 'experience':
        return `<section class="${cls}">${title}${section.items
          .map((item) => {
            const role = [
              `<strong>${escapeHtml(item.title)}</strong>`,
              escapeHtml(item.company),
            ];
            if (item.location) role.push(escapeHtml(item.location));
            const dates = formatRange(
              item.startDate,
              item.endDate,
              item.isCurrent,
              item.datePrecision,
            );
            const bullets = item.condensed ? [] : item.bullets;
            return `<div class="r-entry"><div class="r-entry-head"><span class="r-role">${role.join(' | ')}</span><span class="r-dates">${escapeHtml(dates)}</span></div>${
              bullets.length
                ? `<ul class="r-bullets">${bullets.map((b) => `<li>${escapeHtml(b.text)}</li>`).join('')}</ul>`
                : ''
            }</div>`;
          })
          .join('')}</section>`;
      case 'projects':
        return `<section class="${cls}">${title}${section.items
          .map((item) => {
            const head = [`<strong>${escapeHtml(item.name)}</strong>`];
            if (item.role) head.push(escapeHtml(item.role));
            if (item.url) head.push(escapeHtml(displayUrl(item.url)));
            return `<div class="r-entry"><div class="r-entry-head"><span class="r-role">${head.join(' | ')}</span></div>${
              item.bullets.length
                ? `<ul class="r-bullets">${item.bullets.map((b) => `<li>${escapeHtml(b.text)}</li>`).join('')}</ul>`
                : ''
            }</div>`;
          })
          .join('')}</section>`;
      case 'skills':
        return `<section class="${cls}">${title}${section.groups
          .map(
            (g) =>
              `<p class="r-skill-group">${g.label ? `<span class="r-skill-label">${escapeHtml(g.label)}:</span> ` : ''}${g.skills
                .map((s) => escapeHtml(s.name))
                .join(', ')}</p>`,
          )
          .join('')}</section>`;
      case 'lines':
        return `<section class="${cls}">${title}${section.items
          .map((item) => {
            const head = [`<strong>${escapeHtml(item.heading)}</strong>`];
            if (item.subheading) head.push(escapeHtml(item.subheading));
            return `<div class="r-entry"><div class="r-entry-head"><span class="r-role">${head.join(' | ')}</span>${
              item.date
                ? `<span class="r-dates">${escapeHtml(item.date)}</span>`
                : ''
            }</div>${item.lines.map((l) => `<p class="r-lines">${escapeHtml(l)}</p>`).join('')}</div>`;
          })
          .join('')}</section>`;
    }
  }
}
