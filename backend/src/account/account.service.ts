import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { DataSource } from 'typeorm';
import { User } from '../users/user.entity.js';
import { UsersRepository, type AuthUser } from '../users/users.repository.js';
import { AccountDataRegistry } from './account-data.registry.js';

export interface AccountExport {
  exportedAt: string;
  formatVersion: 1;
  account: { id: string; email: string; createdAt: Date };
  [section: string]: unknown;
}

@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly registry: AccountDataRegistry,
  ) {}

  async export(user: AuthUser): Promise<AccountExport> {
    const result: AccountExport = {
      exportedAt: new Date().toISOString(),
      formatVersion: 1,
      account: { id: user.id, email: user.email, createdAt: user.createdAt },
    };
    for (const contributor of this.registry.all()) {
      result[contributor.exportKey] = await contributor.export(user.id);
    }
    return result;
  }

  /** Permanently deletes the account and everything it owns (FR-007). Requires the current password. */
  async delete(user: AuthUser, password: string): Promise<void> {
    const hash = await this.users.findPasswordHash(user.id);
    if (!(await this.passwordHasher.verify(password, hash ?? undefined))) {
      throw new UnauthorizedException('Password is incorrect');
    }

    const afterCommit: Array<() => Promise<void>> = [];
    await this.dataSource.transaction(async (manager) => {
      for (const contributor of this.registry.all()) {
        const cleanup = await contributor.purge?.(user.id, manager);
        if (cleanup) afterCommit.push(cleanup);
      }
      // FK cascades remove every user-owned row.
      await manager.delete(User, { id: user.id });
    });

    for (const cleanup of afterCommit) {
      try {
        await cleanup();
      } catch (error) {
        // Rows are gone; a leftover file is orphaned but unreachable. Log the id only (no PII).
        this.logger.error(
          `Post-deletion cleanup failed for user ${user.id}: ${(error as Error).name}`,
        );
      }
    }
  }
}
