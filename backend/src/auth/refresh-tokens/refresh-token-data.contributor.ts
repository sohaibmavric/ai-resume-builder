import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../../account/account-data.registry.js';
import {
  RefreshTokenEntity,
  RefreshTokenFamilyRevocationEntity,
} from './refresh-token.entity.js';

/** Refresh tokens have no FK to users (store contract is id-agnostic), so account deletion purges them here. */
@Injectable()
export class RefreshTokenDataContributor implements AccountDataContributor {
  readonly exportKey = 'signIns';

  constructor(registry: AccountDataRegistry) {
    registry.register(this);
  }

  async export(): Promise<unknown> {
    // Token hashes are secrets and are never exported.
    return { note: 'Session tokens are not exported.' };
  }

  async purge(userId: string, manager: EntityManager): Promise<void> {
    await manager.delete(RefreshTokenEntity, { userId });
    await manager.delete(RefreshTokenFamilyRevocationEntity, { userId });
  }
}
