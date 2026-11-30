import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type {
  DesignSettings,
  ResumeContent,
} from '../ai/schemas/resume-content.schema.js';
import type { KeywordReport } from '../matching/match-score.service.js';

export const APPLICATION_STATUSES = [
  'draft',
  'applied',
  'interviewing',
  'offer',
  'rejected',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export type RevisionSource =
  | 'ai_generate'
  | 'section_regenerate'
  | 'user_edit'
  | 'design_change'
  | 'duplicate';

export interface AtsCheck {
  id: string;
  passed: boolean;
  message: string;
}

export type RecommendationKind = 'rewrite' | 'needs_input';

export interface AtsRecommendation {
  /** Stable id (absent on resumes generated before recommendations could be applied). */
  id?: string;
  /** Absent on old resumes: clients treat a set `section` as rewrite, otherwise needs_input. */
  kind?: RecommendationKind;
  severity: 'high' | 'medium' | 'low';
  message: string;
  section: string | null;
}

export interface AtsReport {
  /** Blend of keyword score and format checks, 0–100. */
  overall: number;
  checks: AtsCheck[];
  recommendations: AtsRecommendation[];
  /** Ids of recommendations applied (via section regeneration) up to this revision. */
  appliedRecommendationIds?: string[];
}

export interface GuardrailReport {
  violations: Array<{
    path: string;
    rule: string;
    detail: string;
    action: 'reverted' | 'removed' | 'kept_original';
  }>;
}

@Entity({ name: 'tailored_resumes' })
export class TailoredResume {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'uuid' }) jobDescriptionId: string;
  @Column({ type: 'varchar', length: 160 }) name: string;
  @Column({ type: 'varchar', length: 20, default: 'draft' })
  applicationStatus: ApplicationStatus;
  @Column({ type: 'smallint' }) targetPages: 1 | 2;
  @Column({ type: 'uuid', nullable: true }) currentRevisionId: string | null;
  @Column({ type: 'integer', default: 0 }) revisionCount: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

/** Immutable (UPDATE is rejected by a DB trigger). */
@Entity({ name: 'resume_revisions' })
export class ResumeRevision {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) tailoredResumeId: string;
  @Column({ type: 'integer' }) revisionNumber: number;
  @Column({ type: 'varchar', length: 30 }) source: RevisionSource;
  @Column({ type: 'jsonb' }) content: ResumeContent;
  @Column({ type: 'jsonb' }) design: DesignSettings;
  @Column({ type: 'smallint' }) scoreBefore: number;
  @Column({ type: 'smallint' }) scoreAfter: number;
  @Column({ type: 'jsonb' }) keywordReport: KeywordReport;
  @Column({ type: 'jsonb' }) atsReport: AtsReport;
  @Column({ type: 'jsonb' }) guardrailReport: GuardrailReport;
  @Column({ type: 'integer' }) profileVersion: number;
  @Column({ type: 'smallint', nullable: true }) pageCount: number | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
