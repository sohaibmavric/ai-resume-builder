import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'share_links' })
export class ShareLink {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'uuid' }) tailoredResumeId: string;
  @Column({ type: 'varchar', length: 64 }) token: string;
  @Column({ type: 'varchar', length: 100, nullable: true }) password: string | null;
  @Column({ type: 'boolean', default: false }) hideContact: boolean;
  @Column({ type: 'timestamptz', nullable: true }) expiresAt: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @Column({ type: 'integer', default: 0 }) viewCount: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity({ name: 'share_views' })
export class ShareView {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) shareLinkId: string;
  @Column({ type: 'varchar', length: 64, nullable: true }) ip: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) viewedAt: Date;
}
