import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { ProfileDraft } from '../ai/schemas/profile-draft.schema.js';

export const UPLOAD_STATUSES = [
  'uploaded',
  'parsing',
  'parsed',
  'merged',
  'failed',
  'discarded',
] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

@Entity({ name: 'resume_uploads' })
export class ResumeUpload {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 255 }) originalFilename: string;
  @Column({ type: 'varchar', length: 100 }) mimeType: string;
  @Column({ type: 'integer' }) sizeBytes: number;
  @Column({ type: 'char', length: 64 }) sha256: string;
  /** Private storage key; never exposed in API responses. */
  @Column({ type: 'varchar', length: 200 }) storageKey: string;
  @Column({ type: 'varchar', length: 20, default: 'uploaded' })
  status: UploadStatus;
  /** Resume text (PII): never logged. */
  @Column({ type: 'text' }) extractedText: string;
  @Column({ type: 'jsonb', nullable: true }) draft: ProfileDraft | null;
  @Column({ type: 'varchar', length: 60, nullable: true }) errorCode:
    string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) parsedAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) mergedAt: Date | null;
}
