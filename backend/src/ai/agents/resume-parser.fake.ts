import type { ProfileDraft } from '../schemas/profile-draft.schema.js';

/**
 * Deterministic heuristic parser used only when AI_FAKE=true (tests, offline dev).
 * Handles common single-column layouts: "Title | Company | Location | Mar 2021 – Present" role lines,
 * bullet lines, "Label: a, b, c" skill lines. Confidence is deliberately modest so the review UI highlights it.
 */

const HEADINGS: Record<string, string> = {
  summary: 'summary',
  profile: 'summary',
  'professional summary': 'summary',
  objective: 'summary',
  experience: 'experience',
  'work experience': 'experience',
  'professional experience': 'experience',
  employment: 'experience',
  education: 'education',
  skills: 'skills',
  'technical skills': 'skills',
  certifications: 'certifications',
  certificates: 'certifications',
  projects: 'projects',
  awards: 'awards',
  publications: 'publications',
  volunteering: 'volunteer',
  'volunteer experience': 'volunteer',
};

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  sept: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

const DATE_TOKEN = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{1,2}/\d{4}|\d{4}-\d{2}|\d{4})`;
const RANGE = new RegExp(
  String.raw`(${DATE_TOKEN})\s*(?:-|–|—|to)\s*(${DATE_TOKEN}|present|current|now)`,
  'i',
);
const BULLET = /^\s*(?:[•●▪◦\-*–]|\d+\.)\s+/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /\+?\d[\d\s().-]{7,}\d/;
const URL =
  /\b(?:https?:\/\/)?(?:www\.)?[\w-]+\.(?:com|io|dev|me|org|net|co)(?:\/[\w\-./?=#%]*)?/i;
const DEGREE =
  /\b(B\.?Sc|B\.?S|B\.?A|M\.?Sc|M\.?S|M\.?A|MBA|Ph\.?D|Bachelor|Master|Associate|Diploma|Doctor)\b/i;

export function parseYearMonth(token: string): string | null {
  const t = token.trim().toLowerCase();
  const named = t.match(/^([a-z]+)\.?\s+(\d{4})$/);
  if (named) {
    const month =
      MONTHS[named[1]!.slice(0, 4)] ?? MONTHS[named[1]!.slice(0, 3)];
    return month ? `${named[2]}-${month}` : named[2]!;
  }
  const slash = t.match(/^(\d{1,2})\/(\d{4})$/);
  if (slash) return `${slash[2]}-${slash[1]!.padStart(2, '0')}`;
  if (/^\d{4}-\d{2}$/.test(t) || /^\d{4}$/.test(t)) return t;
  return null;
}

function headingOf(line: string): string | null {
  const key = line.trim().replace(/:$/, '').toLowerCase();
  return HEADINGS[key] ?? null;
}

function splitParts(line: string): string[] {
  // Pipes are the strongest separator: when present, dashes inside a part ("Architect – Associate") are kept.
  const separator = /\s+\|\s+/.test(line) ? /\s+\|\s+/ : /\s+[|·•]\s+|\s+[—–]\s+/;
  return line
    .split(separator)
    .map((p) => p.trim())
    .filter(Boolean);
}

function labelForUrl(url: string): string {
  if (/linkedin/i.test(url)) return 'LinkedIn';
  if (/github/i.test(url)) return 'GitHub';
  return 'Website';
}

function normalizeUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

const SKILL_CATEGORY_BY_LABEL: Array<
  [RegExp, ProfileDraft['skills'][number]['category']]
> = [
  [/tool|platform|cloud|devops|infra|database/i, 'tool'],
  [/soft|interpersonal|leadership/i, 'soft'],
  [/spoken|human languages|languages spoken/i, 'language'],
  [/domain|industry/i, 'domain'],
];

export function fakeParseResume(input: string): ProfileDraft {
  const lines = input.split('\n').map((l) => l.trim());
  const draft: ProfileDraft = {
    contact: {
      fullName: null,
      email: null,
      phone: null,
      location: null,
      links: [],
    },
    headline: null,
    summaries: [],
    experiences: [],
    educations: [],
    skills: [],
    certifications: [],
    projects: [],
    otherItems: [],
  };

  let section = 'header';
  const headerLines: string[] = [];
  const summary: string[] = [];
  let currentExperience: ProfileDraft['experiences'][number] | null = null;
  let currentProject: ProfileDraft['projects'][number] | null = null;

  for (const line of lines) {
    if (!line) continue;
    const heading = headingOf(line);
    if (heading) {
      section = heading;
      currentExperience = null;
      currentProject = null;
      continue;
    }
    switch (section) {
      case 'header':
        headerLines.push(line);
        break;
      case 'summary':
        summary.push(line);
        break;
      case 'experience': {
        const range = line.match(RANGE);
        if (range && !BULLET.test(line)) {
          const parts = splitParts(
            line.replace(range[0], '').replace(/[|,\s]+$/, ''),
          );
          const end = range[2]!.toLowerCase();
          const isCurrent = ['present', 'current', 'now'].includes(end);
          currentExperience = {
            title: { value: parts[0] ?? '', confidence: 0.65 },
            company: { value: parts[1] ?? '', confidence: 0.65 },
            location: parts[2] ?? null,
            startDate: {
              value: parseYearMonth(range[1]!) ?? '',
              confidence: 0.8,
            },
            endDate: isCurrent
              ? null
              : { value: parseYearMonth(range[2]!) ?? '', confidence: 0.8 },
            isCurrent,
            bullets: [],
          };
          draft.experiences.push(currentExperience);
        } else if (currentExperience) {
          const text = line.replace(BULLET, '').trim();
          if (BULLET.test(line) || !currentExperience.bullets.length)
            currentExperience.bullets.push(text);
          else
            currentExperience.bullets[currentExperience.bullets.length - 1] +=
              ` ${text}`;
        }
        break;
      }
      case 'education': {
        const parts = splitParts(line);
        const range = line.match(RANGE);
        const single = line.match(/\b(\d{4})\b(?!.*\d{4})/);
        const degreePart = parts.find((p) => DEGREE.test(p));
        const institution = parts.find(
          (p) => p !== degreePart && !RANGE.test(p) && !/^\d{4}$/.test(p),
        );
        if (!institution) break;
        const degreeMatch = degreePart?.match(DEGREE);
        const degreeEnd = degreeMatch
          ? (degreeMatch.index ?? 0) + degreeMatch[0].length
          : 0;
        const degree =
          degreePart && degreeMatch
            ? degreePart.slice(0, degreeEnd).replace(/\.$/, '').trim()
            : null;
        const field = degreePart
          ? degreePart
              .slice(degreeEnd)
              .replace(/^\s*(?:in|of|,)\s*/i, '')
              .trim()
          : '';
        draft.educations.push({
          institution: { value: institution, confidence: 0.7 },
          degree: degree || null,
          fieldOfStudy: field || null,
          startDate: range ? parseYearMonth(range[1]!) : null,
          endDate: range ? parseYearMonth(range[2]!) : (single?.[1] ?? null),
          grade: null,
          details: [],
        });
        break;
      }
      case 'skills': {
        const [label, list] = line.includes(':')
          ? [
              line.slice(0, line.indexOf(':')),
              line.slice(line.indexOf(':') + 1),
            ]
          : ['', line];
        const category =
          SKILL_CATEGORY_BY_LABEL.find(([re]) => re.test(label))?.[1] ??
          'technical';
        for (const name of list
          .split(/[,;|•]/)
          .map((s) => s.trim())
          .filter(Boolean)) {
          draft.skills.push({
            name: name.slice(0, 80),
            category,
            proficiency: null,
            confidence: 0.75,
          });
        }
        break;
      }
      case 'certifications': {
        const parts = splitParts(line.replace(BULLET, ''));
        const year = line.match(/\b(\d{4})\b/)?.[1] ?? null;
        draft.certifications.push({
          name: parts[0] ?? line,
          issuer: parts[1] && !/^\d{4}$/.test(parts[1]) ? parts[1] : null,
          issueDate: year,
        });
        break;
      }
      case 'projects': {
        if (BULLET.test(line) && currentProject) {
          currentProject.bullets.push(line.replace(BULLET, '').trim());
          break;
        }
        const parts = splitParts(line);
        const url = parts.find((p) => URL.test(p) && !p.includes(' ')) ?? null;
        currentProject = {
          name: parts[0] ?? line,
          description:
            parts.filter((p) => p !== parts[0] && p !== url).join(' — ') ||
            null,
          url: url ? normalizeUrl(url) : null,
          bullets: [],
        };
        draft.projects.push(currentProject);
        break;
      }
      case 'awards':
      case 'publications':
      case 'volunteer': {
        const parts = splitParts(line.replace(BULLET, ''));
        draft.otherItems.push({
          type:
            section === 'awards'
              ? 'award'
              : section === 'publications'
                ? 'publication'
                : 'volunteer',
          sectionTitle: section[0]!.toUpperCase() + section.slice(1),
          title: parts[0] ?? line,
          subtitle: parts[1] ?? null,
          date: line.match(/\b(\d{4})\b/)?.[1] ?? null,
          description: null,
        });
        break;
      }
      default:
        break;
    }
  }

  // Header: name, optional headline, contact tokens.
  const [first, ...rest] = headerLines;
  if (first && !EMAIL.test(first) && first.split(/\s+/).length <= 5) {
    draft.contact.fullName = { value: first, confidence: 0.85 };
  }
  for (const line of rest) {
    const tokens = splitParts(line.replace(/[\s|·•]+$/, ''));
    const isContactLine = tokens.some(
      (tok) => EMAIL.test(tok) || PHONE.test(tok) || URL.test(tok),
    );
    if (!isContactLine) {
      if (!draft.headline)
        draft.headline = { value: line.slice(0, 200), confidence: 0.7 };
      continue;
    }
    for (const token of tokens) {
      if (EMAIL.test(token))
        draft.contact.email = {
          value: token.match(EMAIL)![0],
          confidence: 0.95,
        };
      else if (PHONE.test(token))
        draft.contact.phone = {
          value: token.match(PHONE)![0].trim(),
          confidence: 0.9,
        };
      else if (URL.test(token)) {
        const url = normalizeUrl(token.match(URL)![0]);
        if (!draft.contact.links.some((l) => l.url === url)) draft.contact.links.push({ label: labelForUrl(url), url });
      }
      else if (/,/.test(token) && !draft.contact.location)
        draft.contact.location = { value: token, confidence: 0.6 };
    }
  }
  if (summary.length) draft.summaries.push(summary.join(' ').slice(0, 1200));
  return draft;
}
