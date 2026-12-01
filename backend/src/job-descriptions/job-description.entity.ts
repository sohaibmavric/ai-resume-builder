import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { JdAnalysis } from '../ai/schemas/jd-analysis.schema.js';

export type AnalysisStatus = 'pending' | 'running' | 'done' | 'failed';

@Entity({ name: 'job_descriptions' })
export class JobDescription {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 160, nullable: true }) title:
    string | null;
  @Column({ type: 'varchar', length: 160, nullable: true }) company:
    string | null;
  /** Stored for the user's reference only; never fetched server-side (no SSRF). */
  @Column({ type: 'varchar', length: 1000, nullable: true }) url: string | null;
  @Column({ type: 'text' }) rawText: string;
  @Column({ type: 'char', length: 64 }) textHash: string;
  @Column({ type: 'jsonb', nullable: true }) analysis: JdAnalysis | null;
  @Column({ type: 'varchar', length: 10, default: 'pending' })
  analysisStatus: AnalysisStatus;
  @Column({ type: 'varchar', length: 60, nullable: true }) analysisError:
    string | null;
  @Column({ type: 'timestamptz', nullable: true }) analyzedAt: Date | null;
  @Column({ type: 'varchar', length: 60, nullable: true }) model: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
