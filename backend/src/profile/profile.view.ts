import type { Profile, ProfileLink } from './entities/profile.entity.js';
import type {
  Certification,
  Education,
  Experience,
  ExperienceBullet,
  ProfileItem,
  ProfileSummary,
  Project,
  Skill,
} from './entities/sections.entity.js';

export type ExperienceView = Omit<Experience, 'profileId' | 'bullets'> & {
  bullets: Array<Omit<ExperienceBullet, 'experienceId' | 'experience'>>;
};

export interface ProfileView {
  id: string;
  version: number;
  fullName: string | null;
  headline: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  links: ProfileLink[];
  sectionOrder: string[];
  summaries: Array<Omit<ProfileSummary, 'profileId'>>;
  experiences: ExperienceView[];
  educations: Array<Omit<Education, 'profileId'>>;
  skills: Array<Omit<Skill, 'profileId' | 'normalizedName' | 'createdAt'>>;
  certifications: Array<Omit<Certification, 'profileId'>>;
  projects: Array<Omit<Project, 'profileId'>>;
  items: Array<Omit<ProfileItem, 'profileId'>>;
  completeness: { score: number; missing: string[] };
  updatedAt: Date;
}

export interface ProfileAggregate {
  profile: Profile;
  summaries: ProfileSummary[];
  experiences: Array<Experience & { bullets: ExperienceBullet[] }>;
  educations: Education[];
  skills: Skill[];
  certifications: Certification[];
  projects: Project[];
  items: ProfileItem[];
}

function omit<T extends object, K extends keyof T>(
  obj: T,
  ...keys: K[]
): Omit<T, K> {
  const copy = { ...obj };
  for (const k of keys) delete copy[k];
  return copy;
}

/** What makes a profile ready to generate a strong resume. */
export function completeness(a: ProfileAggregate): {
  score: number;
  missing: string[];
} {
  const checks: Array<[string, boolean]> = [
    ['fullName', !!a.profile.fullName],
    ['email', !!a.profile.email],
    ['headlineOrSummary', !!a.profile.headline || a.summaries.length > 0],
    ['experience', a.experiences.length > 0],
    ['experienceBullets', a.experiences.some((e) => e.bullets.length >= 2)],
    ['education', a.educations.length > 0],
    ['skills', a.skills.length >= 5],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([name]) => name);
  return {
    score: Math.round(((checks.length - missing.length) / checks.length) * 100),
    missing,
  };
}

export function toProfileView(a: ProfileAggregate): ProfileView {
  const p = a.profile;
  return {
    id: p.id,
    version: p.version,
    fullName: p.fullName,
    headline: p.headline,
    email: p.email,
    phone: p.phone,
    location: p.location,
    links: p.links,
    sectionOrder: p.sectionOrder,
    summaries: a.summaries.map((s) => omit(s, 'profileId')),
    experiences: a.experiences.map((e) => ({
      ...omit(e, 'profileId', 'bullets'),
      bullets: e.bullets.map((b) => omit(b, 'experienceId', 'experience')),
    })),
    educations: a.educations.map((e) => omit(e, 'profileId')),
    skills: a.skills.map((s) =>
      omit(s, 'profileId', 'normalizedName', 'createdAt'),
    ),
    certifications: a.certifications.map((c) => omit(c, 'profileId')),
    projects: a.projects.map((x) => omit(x, 'profileId')),
    items: a.items.map((i) => omit(i, 'profileId')),
    completeness: completeness(a),
    updatedAt: p.updatedAt,
  };
}
