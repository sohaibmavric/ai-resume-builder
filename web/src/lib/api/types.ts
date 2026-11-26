/** Response shapes for the profile and upload endpoints (contracts/openapi.yaml + contracts/agents.md). */

export interface ProfileLink {
  label: string;
  url: string;
}

export interface Summary {
  id: string;
  label: string;
  text: string;
  isDefault: boolean;
  position: number;
}

export interface BulletMetric {
  value: string;
  unit?: string | null;
  context?: string | null;
}

export interface Bullet {
  id: string;
  text: string;
  metrics: BulletMetric[] | null;
  skillsUsed: string[];
  position: number;
}

export interface Experience {
  id: string;
  company: string;
  title: string;
  location: string | null;
  employmentType: string | null;
  startDate: string;
  endDate: string | null;
  datePrecision: 'month' | 'year';
  isCurrent: boolean;
  description: string | null;
  position: number;
  bullets: Bullet[];
}

export interface Education {
  id: string;
  institution: string;
  degree: string | null;
  fieldOfStudy: string | null;
  startDate: string | null;
  endDate: string | null;
  grade: string | null;
  honors: string | null;
  details: string[];
  position: number;
}

export const SKILL_CATEGORIES = ['technical', 'tool', 'soft', 'language', 'domain'] as const;
export const PROFICIENCIES = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

export interface Skill {
  id: string;
  name: string;
  category: (typeof SKILL_CATEGORIES)[number];
  proficiency: (typeof PROFICIENCIES)[number] | null;
  years: number | null;
  position: number;
}

export interface Certification {
  id: string;
  name: string;
  issuer: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  credentialId: string | null;
  url: string | null;
  position: number;
}

export interface Project {
  id: string;
  name: string;
  role: string | null;
  url: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
  bullets: string[];
  skillsUsed: string[];
  position: number;
}

export const ITEM_TYPES = ['award', 'publication', 'volunteer', 'custom'] as const;

export interface ProfileItem {
  id: string;
  type: (typeof ITEM_TYPES)[number];
  sectionTitle: string | null;
  title: string;
  subtitle: string | null;
  date: string | null;
  endDate: string | null;
  url: string | null;
  description: string | null;
  bullets: string[];
  position: number;
}

export interface Profile {
  id: string;
  version: number;
  fullName: string | null;
  headline: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  links: ProfileLink[];
  sectionOrder: string[];
  summaries: Summary[];
  experiences: Experience[];
  educations: Education[];
  skills: Skill[];
  certifications: Certification[];
  projects: Project[];
  items: ProfileItem[];
  completeness: { score: number; missing: string[] };
  updatedAt: string;
}

export type SectionName = 'summaries' | 'experiences' | 'educations' | 'skills' | 'certifications' | 'projects' | 'items';

/* ---------- uploads ---------- */

export interface Field<T> {
  value: T;
  confidence: number;
}

export interface ProfileDraft {
  contact: {
    fullName: Field<string> | null;
    email: Field<string> | null;
    phone: Field<string> | null;
    location: Field<string> | null;
    links: ProfileLink[];
  };
  headline: Field<string> | null;
  summaries: string[];
  experiences: Array<{
    company: Field<string>;
    title: Field<string>;
    location: string | null;
    startDate: Field<string>;
    endDate: Field<string> | null;
    isCurrent: boolean;
    bullets: string[];
  }>;
  educations: Array<{
    institution: Field<string>;
    degree: string | null;
    fieldOfStudy: string | null;
    startDate: string | null;
    endDate: string | null;
    grade: string | null;
    details: string[];
  }>;
  skills: Array<{ name: string; category: Skill['category']; proficiency: Skill['proficiency']; confidence: number }>;
  certifications: Array<{ name: string; issuer: string | null; issueDate: string | null }>;
  projects: Array<{ name: string; description: string | null; url: string | null; bullets: string[] }>;
  otherItems: Array<{
    type: ProfileItem['type'];
    sectionTitle: string;
    title: string;
    subtitle: string | null;
    date: string | null;
    description: string | null;
  }>;
}

export type MergeAction = 'add' | 'skip' | 'replace' | 'merge_bullets';

export interface MergePlanItem {
  key: string;
  section: string;
  kind: 'added' | 'duplicate' | 'conflict';
  existingId: string | null;
  summary: string;
  defaultAction: MergeAction;
  allowedActions: MergeAction[];
  issues: string[];
}

export interface Upload {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: 'uploaded' | 'parsing' | 'parsed' | 'merged' | 'failed' | 'discarded';
  errorCode: string | null;
  draft: ProfileDraft | null;
  mergePlan: MergePlanItem[] | null;
  createdAt: string;
  parsedAt: string | null;
  mergedAt: string | null;
}

export interface JobAccepted {
  jobId: string;
  subjectId: string;
}

export interface MergeResult {
  added: number;
  replaced: number;
  bulletsMerged: number;
  skipped: number;
}

export const LOW_CONFIDENCE = 0.7;
