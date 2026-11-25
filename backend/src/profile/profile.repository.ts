import { Injectable } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import { DEFAULT_SECTION_ORDER, Profile } from './entities/profile.entity.js';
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
import type { ProfileAggregate } from './profile.view.js';

const byPosition = { position: 'ASC' as const };

/** Reads the whole master profile. Every query is scoped by the owner's profile id. */
@Injectable()
export class ProfileRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** Creates the profile on first access (one per user; concurrent first calls are safe). */
  async getOrCreate(
    userId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Profile> {
    const existing = await manager.findOneBy(Profile, { userId });
    if (existing) return existing;
    await manager
      .createQueryBuilder()
      .insert()
      .into(Profile)
      .values({
        userId,
        links: [],
        sectionOrder: DEFAULT_SECTION_ORDER,
        version: 1,
      })
      .orIgnore()
      .execute();
    return manager.findOneByOrFail(Profile, { userId });
  }

  async loadAggregate(
    userId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ProfileAggregate> {
    const profile = await this.getOrCreate(userId, manager);
    const where = { profileId: profile.id };
    const [
      summaries,
      experiences,
      educations,
      skills,
      certifications,
      projects,
      items,
    ] = await Promise.all([
      manager.find(ProfileSummary, { where, order: byPosition }),
      manager.find(Experience, {
        where,
        order: { position: 'ASC', startDate: 'DESC' },
      }),
      manager.find(Education, { where, order: byPosition }),
      manager.find(Skill, { where, order: byPosition }),
      manager.find(Certification, { where, order: byPosition }),
      manager.find(Project, { where, order: byPosition }),
      manager.find(ProfileItem, { where, order: byPosition }),
    ]);
    const bullets = experiences.length
      ? await manager.find(ExperienceBullet, {
          where: { experienceId: In(experiences.map((e) => e.id)) },
          order: byPosition,
        })
      : [];
    return {
      profile,
      summaries,
      experiences: experiences.map((e) => ({
        ...e,
        bullets: bullets.filter((b) => b.experienceId === e.id),
      })),
      educations,
      skills,
      certifications,
      projects,
      items,
    };
  }
}
