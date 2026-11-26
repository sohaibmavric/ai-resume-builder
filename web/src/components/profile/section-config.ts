import {
  ITEM_TYPES,
  PROFICIENCIES,
  SKILL_CATEGORIES,
  type Certification,
  type Education,
  type Experience,
  type ProfileItem,
  type Project,
  type SectionName,
  type Skill,
  type Summary,
} from '@/lib/api/types';

export type FieldKind = 'text' | 'textarea' | 'month' | 'checkbox' | 'select' | 'lines' | 'csv' | 'url';

export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  options?: readonly string[];
  hint?: string;
  /** Hidden when another boolean field is true (e.g. endDate when isCurrent). */
  hiddenWhen?: string;
  wide?: boolean;
}

export interface SectionDef<T extends { id: string }> {
  name: SectionName;
  title: string;
  addLabel: string;
  empty: string;
  fields: FieldDef[];
  /** Entry → form values. */
  toForm: (entry: T) => Record<string, unknown>;
  /** Form values → API body. */
  toBody: (values: Record<string, unknown>, entry?: T) => Record<string, unknown>;
  heading: (entry: T) => string;
  subheading?: (entry: T) => string | null;
  details?: (entry: T) => string[];
}

/* ---------- value helpers ---------- */

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const opt = (v: unknown) => str(v) || null;
const lines = (v: unknown) =>
  str(v)
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[•●▪◦\-*–])\s*/, '').trim())
    .filter(Boolean);
const csv = (v: unknown) =>
  str(v)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
/** API dates are YYYY-MM-DD; <input type="month"> wants YYYY-MM. */
export const toMonth = (d: string | null | undefined) => (d ? d.slice(0, 7) : '');
const fromMonth = (v: unknown) => opt(v);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatMonth(d: string | null | undefined, precision: 'month' | 'year' = 'month'): string {
  if (!d) return '';
  const [y, m] = d.split('-');
  if (precision === 'year' || !m) return y ?? '';
  return `${MONTHS[Number(m) - 1] ?? ''} ${y}`;
}
export function formatRange(start: string | null, end: string | null, current = false, precision: 'month' | 'year' = 'month'): string {
  const from = formatMonth(start, precision);
  const to = current ? 'Present' : formatMonth(end, precision);
  return [from, to].filter(Boolean).join(' – ');
}

/* ---------- sections ---------- */

const summaries: SectionDef<Summary> = {
  name: 'summaries',
  title: 'Summaries',
  addLabel: 'Add summary',
  empty: 'Write one or more summary variants (e.g. "Backend focus", "Leadership focus"). Tailoring picks the best fit.',
  fields: [
    { name: 'label', label: 'Label', kind: 'text', required: true, hint: 'Only you see this, e.g. "Backend focus"' },
    { name: 'text', label: 'Summary', kind: 'textarea', required: true, wide: true },
    { name: 'isDefault', label: 'Use as default', kind: 'checkbox' },
  ],
  toForm: (s) => ({ label: s.label, text: s.text, isDefault: s.isDefault }),
  toBody: (v) => ({ label: str(v.label), text: str(v.text), isDefault: !!v.isDefault }),
  heading: (s) => s.label + (s.isDefault ? ' (default)' : ''),
  details: (s) => [s.text],
};

const experiences: SectionDef<Experience> = {
  name: 'experiences',
  title: 'Experience',
  addLabel: 'Add role',
  empty: 'Add every role with its achievements. More detail here means better tailoring later.',
  fields: [
    { name: 'title', label: 'Job title', kind: 'text', required: true },
    { name: 'company', label: 'Company', kind: 'text', required: true },
    { name: 'location', label: 'Location', kind: 'text' },
    { name: 'employmentType', label: 'Employment type', kind: 'text', hint: 'e.g. Full-time, Contract' },
    { name: 'startDate', label: 'Start', kind: 'month', required: true },
    { name: 'endDate', label: 'End', kind: 'month', hiddenWhen: 'isCurrent' },
    { name: 'isCurrent', label: 'I currently work here', kind: 'checkbox' },
    {
      name: 'bullets',
      label: 'Achievements (one per line)',
      kind: 'lines',
      wide: true,
      hint: 'Include real numbers where you have them: they are never invented later.',
    },
  ],
  toForm: (e) => ({
    title: e.title,
    company: e.company,
    location: e.location ?? '',
    employmentType: e.employmentType ?? '',
    startDate: toMonth(e.startDate),
    endDate: toMonth(e.endDate),
    isCurrent: e.isCurrent,
    bullets: e.bullets.map((b) => b.text).join('\n'),
  }),
  toBody: (v, entry) => {
    // Keep ids for bullets whose text is unchanged, so tailored resumes can still trace them.
    const byText = new Map((entry?.bullets ?? []).map((b) => [b.text, b]));
    return {
      title: str(v.title),
      company: str(v.company),
      location: opt(v.location),
      employmentType: opt(v.employmentType),
      startDate: str(v.startDate),
      endDate: v.isCurrent ? null : fromMonth(v.endDate),
      isCurrent: !!v.isCurrent,
      bullets: lines(v.bullets).map((text) => {
        const existing = byText.get(text);
        return existing ? { id: existing.id, text, metrics: existing.metrics, skillsUsed: existing.skillsUsed } : { text };
      }),
    };
  },
  heading: (e) => `${e.title} · ${e.company}`,
  subheading: (e) => [formatRange(e.startDate, e.endDate, e.isCurrent, e.datePrecision), e.location].filter(Boolean).join(' · '),
  details: (e) => e.bullets.map((b) => b.text),
};

const educations: SectionDef<Education> = {
  name: 'educations',
  title: 'Education',
  addLabel: 'Add education',
  empty: 'Degrees, bootcamps, or relevant courses.',
  fields: [
    { name: 'institution', label: 'Institution', kind: 'text', required: true },
    { name: 'degree', label: 'Degree', kind: 'text', hint: 'e.g. BSc, MBA' },
    { name: 'fieldOfStudy', label: 'Field of study', kind: 'text' },
    { name: 'startDate', label: 'Start', kind: 'month' },
    { name: 'endDate', label: 'End', kind: 'month' },
    { name: 'grade', label: 'Grade / GPA', kind: 'text' },
    { name: 'details', label: 'Details (one per line)', kind: 'lines', wide: true, hint: 'Honors, thesis, relevant coursework' },
  ],
  toForm: (e) => ({
    institution: e.institution,
    degree: e.degree ?? '',
    fieldOfStudy: e.fieldOfStudy ?? '',
    startDate: toMonth(e.startDate),
    endDate: toMonth(e.endDate),
    grade: e.grade ?? '',
    details: e.details.join('\n'),
  }),
  toBody: (v) => ({
    institution: str(v.institution),
    degree: opt(v.degree),
    fieldOfStudy: opt(v.fieldOfStudy),
    startDate: fromMonth(v.startDate),
    endDate: fromMonth(v.endDate),
    grade: opt(v.grade),
    details: lines(v.details),
  }),
  heading: (e) => [e.degree, e.fieldOfStudy].filter(Boolean).join(', ') || e.institution,
  subheading: (e) => [e.institution, formatRange(e.startDate, e.endDate)].filter(Boolean).join(' · '),
  details: (e) => e.details,
};

const skills: SectionDef<Skill> = {
  name: 'skills',
  title: 'Skills',
  addLabel: 'Add skill',
  empty: 'List tools, languages and strengths. Only skills listed here can appear in tailored resumes.',
  fields: [
    { name: 'name', label: 'Skill', kind: 'text', required: true },
    { name: 'category', label: 'Category', kind: 'select', options: SKILL_CATEGORIES, required: true },
    { name: 'proficiency', label: 'Proficiency', kind: 'select', options: ['', ...PROFICIENCIES] },
  ],
  toForm: (s) => ({ name: s.name, category: s.category, proficiency: s.proficiency ?? '' }),
  toBody: (v) => ({ name: str(v.name), category: str(v.category) || 'technical', proficiency: opt(v.proficiency) }),
  heading: (s) => s.name,
  subheading: (s) => [s.category, s.proficiency].filter(Boolean).join(' · '),
};

const certifications: SectionDef<Certification> = {
  name: 'certifications',
  title: 'Certifications',
  addLabel: 'Add certification',
  empty: 'Professional certifications and licenses.',
  fields: [
    { name: 'name', label: 'Name', kind: 'text', required: true },
    { name: 'issuer', label: 'Issuer', kind: 'text' },
    { name: 'issueDate', label: 'Issued', kind: 'month' },
    { name: 'url', label: 'Credential URL', kind: 'url' },
  ],
  toForm: (c) => ({ name: c.name, issuer: c.issuer ?? '', issueDate: toMonth(c.issueDate), url: c.url ?? '' }),
  toBody: (v) => ({ name: str(v.name), issuer: opt(v.issuer), issueDate: fromMonth(v.issueDate), url: opt(v.url) }),
  heading: (c) => c.name,
  subheading: (c) => [c.issuer, formatMonth(c.issueDate)].filter(Boolean).join(' · '),
};

const projects: SectionDef<Project> = {
  name: 'projects',
  title: 'Projects',
  addLabel: 'Add project',
  empty: 'Side projects, open source, or notable work projects.',
  fields: [
    { name: 'name', label: 'Name', kind: 'text', required: true },
    { name: 'role', label: 'Your role', kind: 'text' },
    { name: 'url', label: 'URL', kind: 'url' },
    { name: 'description', label: 'Description', kind: 'textarea', wide: true },
    { name: 'bullets', label: 'Highlights (one per line)', kind: 'lines', wide: true },
    { name: 'skillsUsed', label: 'Skills used (comma separated)', kind: 'csv', wide: true },
  ],
  toForm: (p) => ({
    name: p.name,
    role: p.role ?? '',
    url: p.url ?? '',
    description: p.description ?? '',
    bullets: p.bullets.join('\n'),
    skillsUsed: p.skillsUsed.join(', '),
  }),
  toBody: (v) => ({
    name: str(v.name),
    role: opt(v.role),
    url: opt(v.url),
    description: opt(v.description),
    bullets: lines(v.bullets),
    skillsUsed: csv(v.skillsUsed),
  }),
  heading: (p) => p.name,
  subheading: (p) => [p.role, p.url].filter(Boolean).join(' · '),
  details: (p) => [...(p.description ? [p.description] : []), ...p.bullets],
};

const items: SectionDef<ProfileItem> = {
  name: 'items',
  title: 'Awards, publications & more',
  addLabel: 'Add item',
  empty: 'Awards, publications, volunteering, or a custom section (e.g. "Speaking").',
  fields: [
    { name: 'type', label: 'Type', kind: 'select', options: ITEM_TYPES, required: true },
    { name: 'sectionTitle', label: 'Section title', kind: 'text', hint: 'Required for custom sections' },
    { name: 'title', label: 'Title', kind: 'text', required: true },
    { name: 'subtitle', label: 'Organization / publisher', kind: 'text' },
    { name: 'date', label: 'Date', kind: 'month' },
    { name: 'url', label: 'URL', kind: 'url' },
    { name: 'description', label: 'Description', kind: 'textarea', wide: true },
  ],
  toForm: (i) => ({
    type: i.type,
    sectionTitle: i.sectionTitle ?? '',
    title: i.title,
    subtitle: i.subtitle ?? '',
    date: toMonth(i.date),
    url: i.url ?? '',
    description: i.description ?? '',
  }),
  toBody: (v) => ({
    type: str(v.type) || 'award',
    sectionTitle: opt(v.sectionTitle),
    title: str(v.title),
    subtitle: opt(v.subtitle),
    date: fromMonth(v.date),
    url: opt(v.url),
    description: opt(v.description),
  }),
  heading: (i) => i.title,
  subheading: (i) => [i.sectionTitle ?? i.type, i.subtitle, formatMonth(i.date)].filter(Boolean).join(' · '),
  details: (i) => (i.description ? [i.description] : []),
};

export const SECTIONS = { summaries, experiences, educations, skills, certifications, projects, items };
