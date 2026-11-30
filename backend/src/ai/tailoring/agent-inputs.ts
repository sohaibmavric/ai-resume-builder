import type { JdAnalysis } from '../schemas/jd-analysis.schema.js';
import type { ProfileAggregate } from '../../profile/profile.view.js';

/** Compact, id-bearing view of the profile sent to the section builder (no contact PII). */
export interface ProfileDigest {
  headline: string | null;
  summaries: Array<{
    id: string;
    label: string;
    text: string;
    isDefault: boolean;
  }>;
  experiences: Array<{
    id: string;
    title: string;
    company: string;
    startDate: string;
    endDate: string | null;
    isCurrent: boolean;
    bullets: Array<{ id: string; text: string }>;
  }>;
  skills: Array<{ id: string; name: string; category: string }>;
  projects: Array<{
    id: string;
    name: string;
    description: string | null;
    bullets: string[];
    skillsUsed: string[];
  }>;
  educations: Array<{
    id: string;
    institution: string;
    degree: string | null;
    fieldOfStudy: string | null;
    endDate: string | null;
  }>;
  certifications: Array<{ id: string; name: string; issuer: string | null }>;
  items: Array<{
    id: string;
    type: string;
    sectionTitle: string | null;
    title: string;
  }>;
}

export interface JobDigest {
  roleTitle: string;
  seniority: JdAnalysis['seniority'];
  keywords: Array<{ term: string; category: string; importance: string }>;
  responsibilities: string[];
}

export interface SectionBuilderInput {
  profile: ProfileDigest;
  job: JobDigest;
  targetPages: 1 | 2;
  preferredSummaryId: string | null;
  /** Optional user-approved improvement to apply (style/ordering only; never new facts). */
  instruction?: string;
}

export interface BulletWriterInput {
  role: {
    id: string;
    title: string;
    company: string;
    isCurrent: boolean;
    bullets: Array<{ id: string; text: string }>;
  };
  jobKeywords: string[];
  maxBullets: number;
  lockedBulletIds: string[];
  /** Optional user-approved improvement to apply (style/ordering only; never new facts). */
  instruction?: string;
}

export interface FactCheckInput {
  sources: { title: string; company: string; bullets: string[] };
  rewritten: Array<{ index: number; text: string }>;
}

export interface AtsReviewInput {
  resumeText: string;
  jobKeywords: string[];
  keywordReport: { score: number; matched: string[]; missing: string[] };
  formatChecks: Array<{ id: string; passed: boolean; message: string }>;
}

export function buildProfileDigest(a: ProfileAggregate): ProfileDigest {
  return {
    headline: a.profile.headline,
    summaries: a.summaries.map((s) => ({
      id: s.id,
      label: s.label,
      text: s.text,
      isDefault: s.isDefault,
    })),
    experiences: a.experiences.map((e) => ({
      id: e.id,
      title: e.title,
      company: e.company,
      startDate: e.startDate,
      endDate: e.endDate,
      isCurrent: e.isCurrent,
      bullets: e.bullets.map((b) => ({ id: b.id, text: b.text })),
    })),
    skills: a.skills.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
    })),
    projects: a.projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      bullets: p.bullets,
      skillsUsed: p.skillsUsed,
    })),
    educations: a.educations.map((e) => ({
      id: e.id,
      institution: e.institution,
      degree: e.degree,
      fieldOfStudy: e.fieldOfStudy,
      endDate: e.endDate,
    })),
    certifications: a.certifications.map((c) => ({
      id: c.id,
      name: c.name,
      issuer: c.issuer,
    })),
    items: a.items.map((i) => ({
      id: i.id,
      type: i.type,
      sectionTitle: i.sectionTitle,
      title: i.title,
    })),
  };
}

const IMPORTANCE_ORDER: Record<string, number> = {
  required: 0,
  preferred: 1,
  mentioned: 2,
};

export function buildJobDigest(analysis: JdAnalysis): JobDigest {
  return {
    roleTitle: analysis.roleTitle,
    seniority: analysis.seniority,
    keywords: [...analysis.keywords]
      .sort(
        (a, b) =>
          (IMPORTANCE_ORDER[a.importance] ?? 3) -
          (IMPORTANCE_ORDER[b.importance] ?? 3),
      )
      .map((k) => ({
        term: k.term,
        category: k.category,
        importance: k.importance,
      })),
    responsibilities: analysis.responsibilities,
  };
}
