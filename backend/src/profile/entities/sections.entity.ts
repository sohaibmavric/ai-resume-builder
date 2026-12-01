import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';

/** `date` columns are read and written as ISO `YYYY-MM-DD` strings (pg driver default). */
type IsoDate = string;

@Entity({ name: 'profile_summaries' })
export class ProfileSummary {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 80 }) label: string;
  @Column({ type: 'varchar', length: 1200 }) text: string;
  @Column({ type: 'boolean', default: false }) isDefault: boolean;
  @Column({ type: 'integer', default: 0 }) position: number;
}

export interface BulletMetric {
  value: string;
  unit?: string | null;
  context?: string | null;
}

@Entity({ name: 'experiences' })
export class Experience {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 160 }) company: string;
  @Column({ type: 'varchar', length: 160 }) title: string;
  @Column({ type: 'varchar', length: 120, nullable: true }) location:
    string | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) employmentType:
    string | null;
  @Column({ type: 'date' }) startDate: IsoDate;
  @Column({ type: 'date', nullable: true }) endDate: IsoDate | null;
  @Column({ type: 'varchar', length: 5, default: 'month' }) datePrecision:
    'month' | 'year';
  @Column({ type: 'boolean', default: false }) isCurrent: boolean;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'integer', default: 0 }) position: number;

  @OneToMany(() => ExperienceBullet, (b) => b.experience, { cascade: false })
  bullets?: Relation<ExperienceBullet[]>;
}

@Entity({ name: 'experience_bullets' })
export class ExperienceBullet {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) experienceId: string;
  @Column({ type: 'varchar', length: 500 }) text: string;
  @Column({ type: 'jsonb', nullable: true }) metrics: BulletMetric[] | null;
  @Column({ type: 'text', array: true, default: '{}' }) skillsUsed: string[];
  @Column({ type: 'integer', default: 0 }) position: number;

  @ManyToOne(() => Experience, (e) => e.bullets, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'experience_id' })
  experience?: Relation<Experience>;
}

@Entity({ name: 'educations' })
export class Education {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 200 }) institution: string;
  @Column({ type: 'varchar', length: 160, nullable: true }) degree:
    string | null;
  @Column({ type: 'varchar', length: 160, nullable: true }) fieldOfStudy:
    string | null;
  @Column({ type: 'date', nullable: true }) startDate: IsoDate | null;
  @Column({ type: 'date', nullable: true }) endDate: IsoDate | null;
  @Column({ type: 'varchar', length: 40, nullable: true }) grade: string | null;
  @Column({ type: 'text', nullable: true }) honors: string | null;
  @Column({ type: 'text', array: true, default: '{}' }) details: string[];
  @Column({ type: 'integer', default: 0 }) position: number;
}

export const SKILL_CATEGORIES = [
  'technical',
  'tool',
  'soft',
  'language',
  'domain',
] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];
export const PROFICIENCIES = [
  'beginner',
  'intermediate',
  'advanced',
  'expert',
] as const;
export type Proficiency = (typeof PROFICIENCIES)[number];

@Entity({ name: 'skills' })
export class Skill {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 80 }) name: string;
  @Column({ type: 'varchar', length: 80 }) normalizedName: string;
  @Column({ type: 'varchar', length: 20 }) category: SkillCategory;
  @Column({ type: 'varchar', length: 20, nullable: true })
  proficiency: Proficiency | null;
  @Column({
    type: 'numeric',
    precision: 3,
    scale: 1,
    nullable: true,
    transformer: { to: (v) => v, from: (v) => (v === null ? null : Number(v)) },
  })
  years: number | null;
  @Column({ type: 'integer', default: 0 }) position: number;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

@Entity({ name: 'certifications' })
export class Certification {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 160, nullable: true }) issuer:
    string | null;
  @Column({ type: 'date', nullable: true }) issueDate: IsoDate | null;
  @Column({ type: 'date', nullable: true }) expiryDate: IsoDate | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) credentialId:
    string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) url: string | null;
  @Column({ type: 'integer', default: 0 }) position: number;
}

@Entity({ name: 'projects' })
export class Project {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 160 }) name: string;
  @Column({ type: 'varchar', length: 120, nullable: true }) role: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) url: string | null;
  @Column({ type: 'date', nullable: true }) startDate: IsoDate | null;
  @Column({ type: 'date', nullable: true }) endDate: IsoDate | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'text', array: true, default: '{}' }) bullets: string[];
  @Column({ type: 'text', array: true, default: '{}' }) skillsUsed: string[];
  @Column({ type: 'integer', default: 0 }) position: number;
}

export const ITEM_TYPES = [
  'award',
  'publication',
  'volunteer',
  'custom',
] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

@Entity({ name: 'profile_items' })
export class ProfileItem {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) profileId: string;
  @Column({ type: 'varchar', length: 20 }) type: ItemType;
  @Column({ type: 'varchar', length: 80, nullable: true }) sectionTitle:
    string | null;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'varchar', length: 200, nullable: true }) subtitle:
    string | null;
  @Column({ type: 'date', nullable: true }) date: IsoDate | null;
  @Column({ type: 'date', nullable: true }) endDate: IsoDate | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) url: string | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'text', array: true, default: '{}' }) bullets: string[];
  @Column({ type: 'integer', default: 0 }) position: number;
}
