import { Injectable, NotFoundException } from '@nestjs/common';
import {
  In,
  QueryFailedError,
  type EntityManager,
  type EntityTarget,
  type ObjectLiteral,
} from 'typeorm';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { normalizeTerm } from '../matching/normalizer.js';
import { Profile } from './entities/profile.entity.js';
import {
  Certification,
  Education,
  Experience,
  ExperienceBullet,
  ProfileItem,
  ProfileSummary,
  Project,
  Skill,
} from './entities/sections.entity.js';
import {
  toIsoDate,
  toIsoDateOrNull,
  type SectionInput,
  type SectionName,
} from './profile.schemas.js';

type SectionEntity =
  | typeof ProfileSummary
  | typeof Experience
  | typeof Education
  | typeof Skill
  | typeof Certification
  | typeof Project
  | typeof ProfileItem;

export const SECTION_ENTITIES: Record<SectionName, SectionEntity> = {
  summaries: ProfileSummary,
  experiences: Experience,
  educations: Education,
  skills: Skill,
  certifications: Certification,
  projects: Project,
  items: ProfileItem,
};

const PG_UNIQUE_VIOLATION = '23505';

/**
 * All profile writes. Every method takes the transaction's EntityManager and the owner's profile id, so the
 * upload merge and the HTTP API share one implementation. Callers bump the profile version once per transaction.
 */
@Injectable()
export class ProfileWriter {
  async bumpVersion(manager: EntityManager, profileId: string): Promise<void> {
    await manager.increment(Profile, { id: profileId }, 'version', 1);
    await manager.update(Profile, { id: profileId }, { updatedAt: new Date() });
  }

  async create<S extends SectionName>(
    manager: EntityManager,
    profileId: string,
    section: S,
    input: SectionInput<S>,
  ): Promise<string> {
    const entity = SECTION_ENTITIES[section];
    const position = await this.nextPosition(manager, entity, profileId);
    return this.guardDuplicates(section, async () => {
      if (section === 'summaries')
        await this.clearDefaultIfNeeded(
          manager,
          profileId,
          input as SectionInput<'summaries'>,
          null,
        );
      const values = { ...this.toColumns(section, input), profileId, position };
      const saved = (await manager.save(entity as EntityTarget<ObjectLiteral>, values)) as unknown as { id: string };
      if (section === 'experiences')
        await this.replaceBullets(
          manager,
          saved.id,
          (input as SectionInput<'experiences'>).bullets,
        );
      return saved.id;
    });
  }

  async update<S extends SectionName>(
    manager: EntityManager,
    profileId: string,
    section: S,
    id: string,
    input: SectionInput<S>,
  ): Promise<void> {
    const entity = SECTION_ENTITIES[section];
    await this.assertOwned(manager, entity, profileId, id);
    await this.guardDuplicates(section, async () => {
      if (section === 'summaries')
        await this.clearDefaultIfNeeded(
          manager,
          profileId,
          input as SectionInput<'summaries'>,
          id,
        );
      await manager.update(
        entity,
        { id, profileId },
        this.toColumns(section, input) as never,
      );
      if (section === 'experiences')
        await this.replaceBullets(
          manager,
          id,
          (input as SectionInput<'experiences'>).bullets,
        );
    });
  }

  async delete(
    manager: EntityManager,
    profileId: string,
    section: SectionName,
    id: string,
  ): Promise<void> {
    const result = await manager.delete(SECTION_ENTITIES[section], {
      id,
      profileId,
    });
    if (!result.affected) throw new NotFoundException('Entry not found');
  }

  async reorder(
    manager: EntityManager,
    profileId: string,
    section: SectionName,
    ids: string[],
  ): Promise<void> {
    const entity = SECTION_ENTITIES[section];
    const rows = (await manager.find(entity as EntityTarget<ObjectLiteral>, {
      where: { profileId },
      select: { id: true },
    })) as Array<{
      id: string;
    }>;
    const current = new Set(rows.map((r) => r.id));
    if (
      ids.length !== current.size ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !current.has(id))
    ) {
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'ids must list every entry of the section exactly once',
      );
    }
    for (const [position, id] of ids.entries()) {
      await manager.update(entity, { id, profileId }, { position } as never);
    }
  }

  /** Appends bullets to an existing experience (upload merge), skipping texts it already has. */
  async appendBullets(
    manager: EntityManager,
    profileId: string,
    experienceId: string,
    texts: string[],
  ): Promise<number> {
    await this.assertOwned(manager, Experience, profileId, experienceId);
    const existing = await manager.find(ExperienceBullet, {
      where: { experienceId },
      order: { position: 'ASC' },
    });
    const seen = new Set(existing.map((b) => normalizeTerm(b.text)));
    let position = existing.length;
    let added = 0;
    for (const text of texts) {
      const key = normalizeTerm(text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      await manager.save(ExperienceBullet, {
        experienceId,
        text: text.slice(0, 500),
        metrics: null,
        skillsUsed: [],
        position,
      });
      position += 1;
      added += 1;
    }
    return added;
  }

  private toColumns(
    section: SectionName,
    input: unknown,
  ): Record<string, unknown> {
    switch (section) {
      case 'experiences': {
        const {
          bullets: _bullets,
          startDate,
          endDate,
          ...rest
        } = input as SectionInput<'experiences'>;
        const start = toIsoDate(startDate);
        return {
          ...rest,
          startDate: start.date,
          datePrecision: start.precision,
          endDate: toIsoDateOrNull(endDate),
        };
      }
      case 'educations':
      case 'projects': {
        const v = input as SectionInput<'educations'>;
        return {
          ...v,
          startDate: toIsoDateOrNull(v.startDate),
          endDate: toIsoDateOrNull(v.endDate),
        };
      }
      case 'certifications': {
        const v = input as SectionInput<'certifications'>;
        return {
          ...v,
          issueDate: toIsoDateOrNull(v.issueDate),
          expiryDate: toIsoDateOrNull(v.expiryDate),
        };
      }
      case 'items': {
        const v = input as SectionInput<'items'>;
        return {
          ...v,
          date: toIsoDateOrNull(v.date),
          endDate: toIsoDateOrNull(v.endDate),
        };
      }
      case 'skills': {
        const v = input as SectionInput<'skills'>;
        return { ...v, normalizedName: normalizeTerm(v.name).slice(0, 80) };
      }
      default:
        return { ...(input as object) };
    }
  }

  /** Keeps bullet ids stable for bullets the client sends back (tailored resumes reference them). */
  private async replaceBullets(
    manager: EntityManager,
    experienceId: string,
    bullets: SectionInput<'experiences'>['bullets'],
  ): Promise<void> {
    const existing = await manager.find(ExperienceBullet, {
      where: { experienceId },
      select: { id: true },
    });
    const existingIds = new Set(existing.map((b) => b.id));
    const keep = new Set(
      bullets
        .map((b) => b.id)
        .filter((id): id is string => !!id && existingIds.has(id)),
    );
    const toDelete = [...existingIds].filter((id) => !keep.has(id));
    if (toDelete.length)
      await manager.delete(ExperienceBullet, {
        id: In(toDelete),
        experienceId,
      });
    for (const [position, b] of bullets.entries()) {
      const values = {
        experienceId,
        text: b.text,
        metrics: b.metrics,
        skillsUsed: b.skillsUsed,
        position,
      };
      if (b.id && keep.has(b.id))
        await manager.update(
          ExperienceBullet,
          { id: b.id, experienceId },
          values,
        );
      else await manager.save(ExperienceBullet, values);
    }
  }

  private async clearDefaultIfNeeded(
    manager: EntityManager,
    profileId: string,
    input: SectionInput<'summaries'>,
    exceptId: string | null,
  ): Promise<void> {
    if (!input.isDefault) return;
    const qb = manager
      .createQueryBuilder()
      .update(ProfileSummary)
      .set({ isDefault: false })
      .where('profile_id = :profileId', { profileId });
    if (exceptId) qb.andWhere('id <> :exceptId', { exceptId });
    await qb.execute();
  }

  private async nextPosition(
    manager: EntityManager,
    entity: SectionEntity,
    profileId: string,
  ): Promise<number> {
    const row = await manager
      .createQueryBuilder(entity as EntityTarget<ObjectLiteral>, 's')
      .select('COALESCE(MAX(s.position), -1) + 1', 'next')
      .where('s.profile_id = :profileId', { profileId })
      .getRawOne<{ next: number }>();
    return Number(row?.next ?? 0);
  }

  private async assertOwned(
    manager: EntityManager,
    entity: SectionEntity,
    profileId: string,
    id: string,
  ): Promise<void> {
    const exists = await manager.existsBy(
      entity as EntityTarget<ObjectLiteral>,
      { id, profileId },
    );
    if (!exists) throw new NotFoundException('Entry not found');
  }

  private async guardDuplicates<T>(
    section: SectionName,
    write: () => Promise<T>,
  ): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
      ) {
        if (section === 'skills')
          throw new ApiException(
            409,
            'DUPLICATE_SKILL',
            'This skill is already in your profile',
          );
        throw new ApiException(409, 'CONFLICT', 'Duplicate entry');
      }
      throw error;
    }
  }
}
