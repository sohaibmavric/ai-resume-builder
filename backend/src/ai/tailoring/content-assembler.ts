import type { ProfileAggregate } from '../../profile/profile.view.js';
import type { CorpusSections } from '../../matching/match-score.service.js';
import { formatDate } from '../../rendering/template-renderer.js';
import type {
  ResumeBullet,
  ResumeContent,
  ResumeSection,
  SourceRef,
} from '../schemas/resume-content.schema.js';
import type { SectionPlan } from '../schemas/tailoring.schemas.js';

export interface WrittenBullet {
  text: string;
  original: string;
  sourceBulletIds: string[];
  keywordsUsed: string[];
  status: ResumeBullet['status'];
}

export interface AssembleInput {
  aggregate: ProfileAggregate;
  plan: SectionPlan;
  /** Final (guardrail-checked) bullets per experience id. */
  bullets: Map<string, WrittenBullet[]>;
  summary: {
    text: string;
    original: string;
    sourceRefs: SourceRef[];
    status: ResumeBullet['status'];
  } | null;
}

const ITEM_SECTION: Record<string, { key: string; title: string }> = {
  award: { key: 'awards', title: 'Awards' },
  publication: { key: 'publications', title: 'Publications' },
  volunteer: { key: 'volunteer', title: 'Volunteer Experience' },
};

/** Standard ATS section titles (resume-ats-optimizer: use recognizable headers). */
export const STANDARD_TITLES = new Set([
  'Summary',
  'Experience',
  'Skills',
  'Projects',
  'Education',
  'Certifications',
  'Awards',
  'Publications',
  'Volunteer Experience',
]);

/**
 * Builds ResumeContent from the plan. Every structured fact (company, title, dates, location, degree, institution,
 * certification, skill names) is copied from the profile by id here, never taken from AI output (research R3 layer 1).
 */
export function assembleContent({
  aggregate: a,
  plan,
  bullets,
  summary,
}: AssembleInput): ResumeContent {
  const p = a.profile;
  const sections: ResumeSection[] = [];

  const planned = new Map(plan.experiences.map((e) => [e.entryId, e]));
  const experiences = a.experiences
    .filter((e) => planned.has(e.id))
    // Reverse-chronological: current roles first, then by start date.
    .sort(
      (x, y) =>
        Number(y.isCurrent) - Number(x.isCurrent) ||
        y.startDate.localeCompare(x.startDate),
    );
  if (experiences.length) {
    sections.push({
      kind: 'experience',
      key: 'experience',
      title: 'Experience',
      locked: false,
      items: experiences.map((e) => {
        const condensed = planned.get(e.id)!.condense;
        return {
          entryId: e.id,
          company: e.company,
          title: e.title,
          location: e.location,
          startDate: e.startDate,
          endDate: e.endDate,
          isCurrent: e.isCurrent,
          datePrecision: e.datePrecision,
          condensed,
          bullets: condensed
            ? []
            : (bullets.get(e.id) ?? []).map((b, i) => ({
                id: `${e.id}:b${i}`,
                text: b.text,
                original: b.original,
                sourceBulletIds: b.sourceBulletIds,
                status: b.status,
                keywordsUsed: b.keywordsUsed,
                locked: false,
              })),
        };
      }),
    });
  }

  const skillsById = new Map(a.skills.map((s) => [s.id, s]));
  const groups = plan.skillGroups
    .map((g) => ({
      label: g.label,
      skills: g.skillIds
        .map((id) => skillsById.get(id))
        .filter((s): s is NonNullable<typeof s> => !!s)
        .map((s) => ({ id: s.id, name: s.name })),
    }))
    .filter((g) => g.skills.length);
  if (groups.length)
    sections.push({
      kind: 'skills',
      key: 'skills',
      title: 'Skills',
      locked: false,
      groups,
    });

  const projectsById = new Map(a.projects.map((x) => [x.id, x]));
  const projects = [...plan.projects]
    .filter((x) => x.relevance > 0 && projectsById.has(x.entryId))
    .sort((x, y) => y.relevance - x.relevance)
    .map((x) => projectsById.get(x.entryId)!);
  if (projects.length) {
    sections.push({
      kind: 'projects',
      key: 'projects',
      title: 'Projects',
      locked: false,
      items: projects.map((x) => ({
        entryId: x.id,
        name: x.name,
        role: x.role,
        url: x.url,
        // Description first, then highlights: both are the user's own facts (dropping either loses keywords).
        bullets: [...(x.description ? [x.description] : []), ...x.bullets].map(
          (text, i) => ({
            id: `${x.id}:b${i}`,
            text,
            original: text,
            sourceBulletIds: [],
            status: 'original' as const,
            keywordsUsed: [],
            locked: false,
          }),
        ),
      })),
    });
  }

  const educationIds = new Set(plan.educationIds);
  const educations = a.educations.filter((e) => educationIds.has(e.id));
  if (educations.length) {
    sections.push({
      kind: 'lines',
      key: 'education',
      title: 'Education',
      locked: false,
      items: educations.map((e) => ({
        entryId: e.id,
        heading:
          [e.degree, e.fieldOfStudy].filter(Boolean).join(', ') ||
          e.institution,
        subheading: e.degree || e.fieldOfStudy ? e.institution : null,
        date: e.endDate ? formatDate(e.endDate, 'year') : null,
        lines: [
          ...(e.grade ? [`Grade: ${e.grade}`] : []),
          ...(e.honors ? [e.honors] : []),
          ...e.details,
        ],
      })),
    });
  }

  const certIds = new Set(plan.certificationIds);
  const certs = a.certifications.filter((c) => certIds.has(c.id));
  if (certs.length) {
    sections.push({
      kind: 'lines',
      key: 'certifications',
      title: 'Certifications',
      locked: false,
      items: certs.map((c) => ({
        entryId: c.id,
        heading: c.name,
        subheading: c.issuer,
        date: c.issueDate ? formatDate(c.issueDate) : null,
        lines: [],
      })),
    });
  }

  const itemIds = new Set(plan.itemIds);
  const byKey = new Map<
    string,
    { title: string; items: Array<(typeof a.items)[number]> }
  >();
  for (const item of a.items.filter((i) => itemIds.has(i.id))) {
    const meta = ITEM_SECTION[item.type] ?? {
      key: `custom:${item.sectionTitle ?? 'Additional'}`,
      title: item.sectionTitle ?? 'Additional',
    };
    const group = byKey.get(meta.key) ?? { title: meta.title, items: [] };
    group.items.push(item);
    byKey.set(meta.key, group);
  }
  for (const [key, group] of byKey) {
    sections.push({
      kind: 'lines',
      key,
      title: group.title,
      locked: false,
      items: group.items.map((i) => ({
        entryId: i.id,
        heading: i.title,
        subheading: i.subtitle,
        date: i.date ? formatDate(i.date) : null,
        lines: [...(i.description ? [i.description] : []), ...i.bullets],
      })),
    });
  }

  return {
    header: {
      fullName: p.fullName ?? '',
      headline: p.headline,
      email: p.email,
      phone: p.phone,
      location: p.location,
      links: p.links,
    },
    summary: summary && summary.text ? { ...summary, locked: false } : null,
    sections,
    omitted: [],
  };
}

/** The resume as searchable text, by placement (the "after" corpus for the match score). */
export function contentCorpus(content: ResumeContent): CorpusSections {
  const out: Required<CorpusSections> = {
    summary: content.header.headline ?? '',
    skills: '',
    experience: '',
    education: '',
    other: '',
  };
  if (content.summary) out.summary += `\n${content.summary.text}`;
  for (const s of content.sections) {
    if (s.kind === 'skills')
      out.skills += `\n${s.groups.flatMap((g) => g.skills.map((k) => k.name)).join('\n')}`;
    else if (s.kind === 'experience')
      out.experience += `\n${s.items.flatMap((i) => [i.title, i.company, ...(i.condensed ? [] : i.bullets.map((b) => b.text))]).join('\n')}`;
    else if (s.kind === 'projects')
      out.experience += `\n${s.items.flatMap((i) => [i.name, ...i.bullets.map((b) => b.text)]).join('\n')}`;
    else if (s.key === 'education')
      out.education += `\n${s.items.flatMap((i) => [i.heading, i.subheading ?? '', ...i.lines]).join('\n')}`;
    else
      out.other += `\n${s.items.flatMap((i) => [i.heading, i.subheading ?? '', ...i.lines]).join('\n')}`;
  }
  return out;
}

/** Plain text of the resume (for the ATS reviewer agent). */
export function contentText(content: ResumeContent): string {
  const c = contentCorpus(content);
  return [
    content.header.fullName,
    c.summary,
    c.experience,
    c.skills,
    c.education,
    c.other,
  ]
    .join('\n\n')
    .trim();
}
