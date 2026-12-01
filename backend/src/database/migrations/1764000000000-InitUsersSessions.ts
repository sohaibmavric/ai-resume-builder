import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Users plus the refresh-token store used by @nestjs/authentication's TokenService. */
export class InitUsersSessions1764000000000 implements MigrationInterface {
  name = 'InitUsersSessions1764000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "citext"`);
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "email" citext NOT NULL,
        "password_hash" text NOT NULL,
        "password_changed_at" timestamptz NOT NULL DEFAULT now(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_users_email" UNIQUE ("email")
      )`);
    // id = SHA-256 of the opaque refresh token (never the token itself).
    // user_id has no FK: the store contract is id-agnostic; AccountService deletes rows on account deletion.
    await queryRunner.query(`
      CREATE TABLE "refresh_tokens" (
        "id" varchar(128) PRIMARY KEY,
        "family_id" varchar(128) NOT NULL,
        "user_id" varchar(128) NOT NULL,
        "created_at" timestamptz NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "family_expires_at" timestamptz NOT NULL,
        "used_at" timestamptz NULL,
        "claims" jsonb NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_refresh_tokens_user" ON "refresh_tokens" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_refresh_tokens_family_expiry" ON "refresh_tokens" ("family_expires_at")`,
    );
    // Separate table so a revocation also covers tokens of the family saved later.
    await queryRunner.query(`
      CREATE TABLE "refresh_token_family_revocations" (
        "family_id" varchar(128) PRIMARY KEY,
        "user_id" varchar(128) NULL,
        "revoked_at" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "refresh_token_family_revocations"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "refresh_tokens"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
    // Extensions stay installed: later schemas may depend on them.
  }
}
