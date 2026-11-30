/** Job description, catalog, job and resume shapes (contracts/openapi.yaml, contracts/agents.md). */

export type KeywordCategory = 'hard_skill' | 'tool' | 'soft_skill' | 'certification' | 'responsibility' | 'domain';
export type KeywordImportance = 'required' | 'preferred' | 'mentioned';

export interface KeywordHit {
  term: string;
  category: KeywordCategory;
  importance: KeywordImportance;
  weight: number;
  placement?: string[];
}

export interface KeywordReport {
  score: number;
  matched: KeywordHit[];
  missing: KeywordHit[];
}

export interface JdAnalysis {
  roleTitle: string;
  seniority: string;
  keywords: Array<{ term: string; category: KeywordCategory; importance: KeywordImportance; synonyms: string[] }>;
  responsibilities: string[];
  summary: string;
}

export interface JobDescriptionSummary {
  id: string;
  title: string | null;
  company: string | null;
  url: string | null;
  analysisStatus: 'pending' | 'running' | 'done' | 'failed';
  roleTitle: string | null;
  matchScore: number | null;
  createdAt: string;
}

export interface JobDescription extends JobDescriptionSummary {
  text: string;
  analysis: JdAnalysis | null;
  analysisError: string | null;
  match: KeywordReport | null;
  warnings: string[];
}

export interface CatalogTemplate {
  id: string;
  name: string;
  atsSafe: boolean;
  description: string;
}
export interface CatalogTheme {
  id: string;
  name: string;
  accent: string;
  accentMuted: string;
}
export interface CatalogFont {
  id: string;
  family: string;
  category: 'sans' | 'serif';
  note?: string;
}

export interface DesignSettings {
  templateId: string;
  themeId: string;
  fontId: string;
  fontSizePt: number;
  marginsIn: number;
  lineHeight: number;
  sectionOrder: string[];
  pageSize: 'letter' | 'a4';
}

export interface Catalog {
  templates: CatalogTemplate[];
  themes: CatalogTheme[];
  fonts: CatalogFont[];
  defaults: DesignSettings;
}

export interface Job {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  subjectId: string | null;
  result: Record<string, unknown> | null;
  errorCode: string | null;
  progress: string | null;
}

export type ApplicationStatus = 'draft' | 'applied' | 'interviewing' | 'offer' | 'rejected';
export const APPLICATION_STATUSES: ApplicationStatus[] = ['draft', 'applied', 'interviewing', 'offer', 'rejected'];

export type ItemStatus = 'ai' | 'accepted' | 'rejected' | 'edited' | 'original';

export interface ResumeBullet {
  id: string;
  text: string;
  original: string;
  status: ItemStatus;
  keywordsUsed: string[];
  sourceBulletIds: string[];
  locked: boolean;
  unverified?: boolean;
}

export interface ResumeContent {
  header: { fullName: string; headline: string | null; email: string | null; phone: string | null; location: string | null };
  summary: { text: string; original: string; status: ItemStatus; locked: boolean; unverified?: boolean } | null;
  sections: Array<
    | { kind: 'experience'; key: string; title: string; locked: boolean; items: Array<{ entryId: string; company: string; title: string; condensed: boolean; bullets: ResumeBullet[] }> }
    | { kind: 'projects'; key: string; title: string; locked: boolean; items: Array<{ entryId: string; name: string; bullets: ResumeBullet[] }> }
    | { kind: 'skills'; key: string; title: string; locked: boolean; groups: Array<{ label: string; skills: Array<{ id: string; name: string }> }> }
    | { kind: 'lines'; key: string; title: string; locked: boolean; items: Array<{ entryId: string; heading: string; subheading: string | null; date: string | null; lines: string[] }> }
  >;
  omitted: Array<{ path: string; label: string; reason: 'page_fit' | 'low_relevance' | 'guardrail' }>;
}

export interface ResumeSummary {
  id: string;
  name: string;
  jobDescription: { id: string; title: string | null; company: string | null };
  applicationStatus: ApplicationStatus;
  targetPages: number;
  templateId: string | null;
  scoreBefore: number | null;
  scoreAfter: number | null;
  profileVersion: number | null;
  revisionCount: number;
  createdAt: string;
  updatedAt: string;
}

export type RecommendationKind = 'rewrite' | 'needs_input';

export interface Recommendation {
  /** Absent on very old payloads; the server fills it on read. */
  id?: string;
  /** Absent on resumes generated before classification existed. */
  kind?: RecommendationKind;
  severity: 'high' | 'medium' | 'low';
  message: string;
  section: string | null;
}

export interface ResumeRevision {
  id: string;
  revisionNumber: number;
  source: string;
  content: ResumeContent;
  design: DesignSettings;
  scoreBefore: number;
  scoreAfter: number;
  keywordReport: KeywordReport;
  atsReport: {
    overall: number;
    checks: Array<{ id: string; passed: boolean; message: string }>;
    recommendations: Recommendation[];
    /** Ids of recommendations applied up to this revision. */
    appliedRecommendationIds?: string[];
  };
  guardrailReport: { violations: Array<{ path: string; rule: string; detail: string; action: string }> };
  pageCount: number | null;
  createdAt: string;
}

export interface ResumeDetail extends ResumeSummary {
  revision: ResumeRevision | null;
}

export interface RevisionMeta {
  id: string;
  revisionNumber: number;
  source: 'ai_generate' | 'section_regenerate' | 'user_edit' | 'design_change' | 'duplicate';
  scoreAfter: number;
  pageCount: number | null;
  createdAt: string;
}

export interface RevisionComparison {
  a: { id: string; resumeId: string; resumeName: string; revisionNumber: number; scoreAfter: number; templateId: string; createdAt: string };
  b: { id: string; resumeId: string; resumeName: string; revisionNumber: number; scoreAfter: number; templateId: string; createdAt: string };
  scoreDelta: number;
  summary: { a: string | null; b: string | null; changed: boolean };
  sections: Array<{ key: string; title: string; onlyInA: string[]; onlyInB: string[]; unchanged: number }>;
  design: Array<{ field: string; a: unknown; b: unknown }>;
  keywords: { onlyInA: string[]; onlyInB: string[] };
}
