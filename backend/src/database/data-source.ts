import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import {
  RefreshTokenEntity,
  RefreshTokenFamilyRevocationEntity,
} from '../auth/refresh-tokens/refresh-token.entity.js';
import { AssistantConversation, AssistantMessage, AssistantUsage, ProfileChangeProposal } from '../assistant/entities.js';
import { JobDescription } from '../job-descriptions/job-description.entity.js';
import { GenerationJob } from '../jobs/generation-job.entity.js';
import { Profile } from '../profile/entities/profile.entity.js';
import {
  Certification,
  Education,
  Experience,
  ExperienceBullet,
  ProfileItem,
  ProfileSummary,
  Project,
  Skill,
} from '../profile/entities/sections.entity.js';
import { ResumeRevision, TailoredResume } from '../resumes/entities.js';
import { ResumeUpload } from '../uploads/resume-upload.entity.js';
import { User } from '../users/user.entity.js';
import { InitUsersSessions1764000000000 } from './migrations/1764000000000-InitUsersSessions.js';
import { GenerationJobs1764000000001 } from './migrations/1764000000001-GenerationJobs.js';
import { ProfileSchema1764000000002 } from './migrations/1764000000002-ProfileSchema.js';
import { ResumeUploads1764000000003 } from './migrations/1764000000003-ResumeUploads.js';
import { JobDescriptions1764000000004 } from './migrations/1764000000004-JobDescriptions.js';
import { TailoredResumes1764000000005 } from './migrations/1764000000005-TailoredResumes.js';
import { RevocationPruneIndex1764000000006 } from './migrations/1764000000006-RevocationPruneIndex.js';
import { ResumeSearchTrigram1764000000007 } from './migrations/1764000000007-ResumeSearchTrigram.js';
import { ProfileAssistant1764000000008 } from './migrations/1764000000008-ProfileAssistant.js';
import { AssistantUsageAndGuards1764000000009 } from './migrations/1764000000009-AssistantUsageAndGuards.js';
import { ShareLinks1764000000010 } from './migrations/1764000000010-ShareLinks.js';
import { ShareLink, ShareView } from '../sharing/share-link.entity.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';

/** Explicit lists (no globs) so the same config works in the app, the CLI (dist) and Vitest. */
export const entities = [
  User,
  RefreshTokenEntity,
  RefreshTokenFamilyRevocationEntity, GenerationJob,
  Profile,
  ProfileSummary,
  Experience,
  ExperienceBullet,
  Education,
  Skill,
  Certification,
  Project,
  ProfileItem,
  ResumeUpload,
  JobDescription,
  TailoredResume,
  ResumeRevision,
  AssistantConversation,
  AssistantMessage,
  ProfileChangeProposal,
  AssistantUsage,
  ShareLink,
  ShareView,
];
export const migrations = [InitUsersSessions1764000000000, GenerationJobs1764000000001, ProfileSchema1764000000002, ResumeUploads1764000000003, JobDescriptions1764000000004, TailoredResumes1764000000005, RevocationPruneIndex1764000000006, ResumeSearchTrigram1764000000007, ProfileAssistant1764000000008, AssistantUsageAndGuards1764000000009, ShareLinks1764000000010];

export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities,
    migrations,
    synchronize: false,
    migrationsRun: false,
    namingStrategy: new SnakeNamingStrategy(),
    logging: ['error', 'migration'],
  };
}

/** Used by the TypeORM CLI: `typeorm -d dist/database/data-source.js migration:run`. */
export default new DataSource(
  buildDataSourceOptions(
    process.env.DATABASE_URL ??
      'postgres://resume:resume@localhost:5434/resume_builder',
  ),
);
