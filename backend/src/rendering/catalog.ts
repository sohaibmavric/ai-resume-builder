import type { DesignSettings } from '../ai/schemas/resume-content.schema.js';

export interface TemplateInfo {
  id: string;
  name: string;
  atsSafe: boolean;
  description: string;
}

export interface ThemeInfo {
  id: string;
  name: string;
  accent: string;
  accentMuted: string;
}

export interface FontInfo {
  id: string;
  family: string;
  category: 'sans' | 'serif';
  /** @fontsource package and file prefix (woff2 files are embedded in every PDF). */
  pkg: string;
  note?: string;
}

/** Five single-column ATS-safe templates plus one designed template that is clearly labelled (FR-050). */
export const TEMPLATES: TemplateInfo[] = [
  {
    id: 'classic',
    name: 'Classic',
    atsSafe: true,
    description:
      'Centered header, ruled section titles. Safe for every industry.',
  },
  {
    id: 'modern',
    name: 'Modern',
    atsSafe: true,
    description: 'Left-aligned header with an accent color and clean spacing.',
  },
  {
    id: 'compact',
    name: 'Compact',
    atsSafe: true,
    description: 'Tighter spacing to fit more experience on one page.',
  },
  {
    id: 'executive',
    name: 'Executive',
    atsSafe: true,
    description: 'Larger name and small-caps titles for senior roles.',
  },
  {
    id: 'minimal',
    name: 'Minimal',
    atsSafe: true,
    description: 'Monochrome and airy; lets the content speak.',
  },
  {
    id: 'creative',
    name: 'Creative',
    atsSafe: false,
    description: 'Colored header and sidebar for portfolios and design roles. Not ATS-optimized: use an ATS-safe template for online applications.',
  },
];

/** Accent palettes (FR-051): accent on name/titles/rules only; body text stays near-black for parsing and contrast. */
export const THEMES: ThemeInfo[] = [
  { id: 'navy', name: 'Navy', accent: '#1e3a8a', accentMuted: '#dbe4f5' },
  { id: 'slate', name: 'Slate', accent: '#334155', accentMuted: '#e2e8f0' },
  { id: 'emerald', name: 'Emerald', accent: '#047857', accentMuted: '#d1fae5' },
  { id: 'teal', name: 'Teal', accent: '#0f766e', accentMuted: '#ccfbf1' },
  {
    id: 'burgundy',
    name: 'Burgundy',
    accent: '#881337',
    accentMuted: '#ffe4e6',
  },
  { id: 'indigo', name: 'Indigo', accent: '#4338ca', accentMuted: '#e0e7ff' },
  {
    id: 'charcoal',
    name: 'Charcoal',
    accent: '#111827',
    accentMuted: '#e5e7eb',
  },
  { id: 'ocean', name: 'Ocean', accent: '#0369a1', accentMuted: '#e0f2fe' },
];

/** ATS-safe fonts (FR-051), OFL-licensed and embedded. Arimo/Carlito/Tinos are metric-compatible with Arial/Calibri/Times. */
export const FONTS: FontInfo[] = [
  {
    id: 'arimo',
    family: 'Arimo',
    category: 'sans',
    pkg: 'arimo',
    note: 'Arial-compatible',
  },
  {
    id: 'carlito',
    family: 'Carlito',
    category: 'sans',
    pkg: 'carlito',
    note: 'Calibri-compatible',
  },
  {
    id: 'tinos',
    family: 'Tinos',
    category: 'serif',
    pkg: 'tinos',
    note: 'Times New Roman-compatible',
  },
  { id: 'inter', family: 'Inter', category: 'sans', pkg: 'inter' },
  { id: 'lato', family: 'Lato', category: 'sans', pkg: 'lato' },
  { id: 'roboto', family: 'Roboto', category: 'sans', pkg: 'roboto' },
  {
    id: 'source-sans-3',
    family: 'Source Sans 3',
    category: 'sans',
    pkg: 'source-sans-3',
  },
  {
    id: 'merriweather',
    family: 'Merriweather',
    category: 'serif',
    pkg: 'merriweather',
  },
];

export const DEFAULT_SECTION_ORDER = [
  'summary',
  'experience',
  'skills',
  'projects',
  'education',
  'certifications',
];

export const DEFAULT_DESIGN: DesignSettings = {
  templateId: 'classic',
  themeId: 'navy',
  fontId: 'arimo',
  fontSizePt: 10.5,
  marginsIn: 0.7,
  lineHeight: 1.3,
  sectionOrder: DEFAULT_SECTION_ORDER,
  pageSize: 'letter',
};

export function findTemplate(id: string): TemplateInfo | undefined {
  return TEMPLATES.find((t) => t.id === id);
}
export function findTheme(id: string): ThemeInfo | undefined {
  return THEMES.find((t) => t.id === id);
}
export function findFont(id: string): FontInfo | undefined {
  return FONTS.find((f) => f.id === id);
}
