import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * A feature module's share of a user's data (FR-006 export, FR-007 delete).
 * Modules register from their constructor: `registry.register(this)`.
 */
export interface AccountDataContributor {
  /** Section name in the export file, e.g. `profile`, `uploads`. */
  readonly exportKey: string;
  /** JSON-serializable data owned by the user. Never include password/token hashes. */
  export(userId: string): Promise<unknown>;
  /**
   * Deletes rows not removed by the users FK cascade, inside the deletion transaction. May return work to run
   * after commit (e.g. deleting stored files), so a rolled-back deletion never loses files.
   */
  purge?(
    userId: string,
    manager: EntityManager,
  ): Promise<(() => Promise<void>) | void>;
}

@Injectable()
export class AccountDataRegistry {
  private readonly contributors = new Map<string, AccountDataContributor>();

  register(contributor: AccountDataContributor): void {
    if (this.contributors.has(contributor.exportKey)) {
      throw new Error(
        `Duplicate account data contributor: ${contributor.exportKey}`,
      );
    }
    this.contributors.set(contributor.exportKey, contributor);
  }

  all(): AccountDataContributor[] {
    return [...this.contributors.values()];
  }
}
