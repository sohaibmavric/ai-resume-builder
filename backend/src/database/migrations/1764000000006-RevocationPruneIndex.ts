import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Supports pruning of old refresh-token family revocations (runs on every token save). */
export class RevocationPruneIndex1764000000006 implements MigrationInterface {
  name = 'RevocationPruneIndex1764000000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_refresh_token_family_revocations_revoked_at" ON "refresh_token_family_revocations" ("revoked_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_refresh_token_family_revocations_revoked_at"`,
    );
  }
}
