import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { Profile } from './entities/profile.entity.js';
import { ProfileRepository } from './profile.repository.js';
import type {
  ProfileHeaderInput,
  SectionInput,
  SectionName,
} from './profile.schemas.js';
import {
  toProfileView,
  type ProfileAggregate,
  type ProfileView,
} from './profile.view.js';
import { ProfileWriter } from './profile.writer.js';

@Injectable()
export class ProfileService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly repository: ProfileRepository,
    private readonly writer: ProfileWriter,
  ) {}

  async get(userId: string): Promise<ProfileView> {
    return toProfileView(await this.repository.loadAggregate(userId));
  }

  /** Full aggregate for other modules (tailoring, matching). */
  loadAggregate(userId: string): Promise<ProfileAggregate> {
    return this.repository.loadAggregate(userId);
  }

  async updateHeader(
    userId: string,
    input: ProfileHeaderInput,
    expectedVersion?: number,
  ): Promise<ProfileView> {
    return this.write(userId, expectedVersion, async (manager, profile) => {
      const changes = Object.fromEntries(
        Object.entries(input).filter(([, v]) => v !== undefined),
      );
      if (Object.keys(changes).length)
        await manager.update(Profile, { id: profile.id }, changes);
    });
  }

  async createEntry<S extends SectionName>(
    userId: string,
    section: S,
    input: SectionInput<S>,
  ): Promise<ProfileView> {
    return this.write(userId, undefined, (manager, profile) =>
      this.writer
        .create(manager, profile.id, section, input)
        .then(() => undefined),
    );
  }

  async updateEntry<S extends SectionName>(
    userId: string,
    section: S,
    id: string,
    input: SectionInput<S>,
    expectedVersion?: number,
  ): Promise<ProfileView> {
    return this.write(userId, expectedVersion, (manager, profile) =>
      this.writer.update(manager, profile.id, section, id, input),
    );
  }

  async deleteEntry(
    userId: string,
    section: SectionName,
    id: string,
  ): Promise<void> {
    await this.write(userId, undefined, (manager, profile) =>
      this.writer.delete(manager, profile.id, section, id),
    );
  }

  async reorder(
    userId: string,
    section: SectionName,
    ids: string[],
  ): Promise<void> {
    await this.write(userId, undefined, (manager, profile) =>
      this.writer.reorder(manager, profile.id, section, ids),
    );
  }

  /**
   * One transaction per write: locks the profile row (serializes concurrent edits), checks the optimistic
   * version when the client sent If-Match, applies the change and bumps the version.
   */
  async write(
    userId: string,
    expectedVersion: number | undefined,
    change: (manager: EntityManager, profile: Profile) => Promise<void>,
  ): Promise<ProfileView> {
    await this.repository.getOrCreate(userId);
    return this.dataSource.transaction(async (manager) => {
      const profile = await manager.findOneOrFail(Profile, {
        where: { userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        expectedVersion !== undefined &&
        expectedVersion !== profile.version
      ) {
        throw new ApiException(
          412,
          'VERSION_CONFLICT',
          'Your profile changed in another tab. Reload and try again.',
        );
      }
      await change(manager, profile);
      await this.writer.bumpVersion(manager, profile.id);
      return toProfileView(
        await this.repository.loadAggregate(userId, manager),
      );
    });
  }
}
