import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Assistant hardening: an append-only usage log (clearing a conversation no longer resets the daily quota), a
 * separate column for server-added reply notes, and a unique index so a conversation never holds two identical
 * pending proposals.
 */
export class AssistantUsageAndGuards1764000000009 implements MigrationInterface {
  name = 'AssistantUsageAndGuards1764000000009';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "assistant_usage" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_assistant_usage_user_created" ON "assistant_usage" ("user_id", "created_at")`,
    );
    // Keep today's usage intact across the switch from counting messages.
    await queryRunner.query(`
      INSERT INTO "assistant_usage" ("user_id", "created_at")
      SELECT c."user_id", m."created_at"
      FROM "assistant_messages" m
      JOIN "assistant_conversations" c ON c."id" = m."conversation_id"
      WHERE m."role" = 'user'`);
    await queryRunner.query(
      `ALTER TABLE "assistant_messages" ADD COLUMN "note" text NULL`,
    );
    // 'gap' cards are suggested by the app for missing job keywords; rejecting one records the keyword as declined.
    await queryRunner.query(
      `ALTER TABLE "profile_change_proposals" ADD COLUMN "origin" varchar(10) NOT NULL DEFAULT 'chat' CHECK ("origin" IN ('gap', 'chat'))`,
    );
    // Existing data may already hold duplicate pending proposals, which would make the index fail. Keep the oldest of
    // each duplicate group and mark the rest rejected. down() does not restore them (the rows only lost a duplicate).
    await queryRunner.query(`
      UPDATE "profile_change_proposals" p
      SET "status" = 'rejected', "decided_at" = now()
      FROM (
        SELECT "id", row_number() OVER (
          PARTITION BY "conversation_id", "type", lower(btrim(COALESCE("payload"->>'skillId', "payload"->>'text', "payload"->>'name')))
          ORDER BY "created_at", "id"
        ) AS rn
        FROM "profile_change_proposals"
        WHERE "status" = 'pending'
      ) d
      WHERE p."id" = d."id" AND d.rn > 1`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_profile_change_proposals_pending" ON "profile_change_proposals"
        ("conversation_id", "type", (lower(btrim(COALESCE("payload"->>'skillId', "payload"->>'text', "payload"->>'name')))))
        WHERE "status" = 'pending'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_profile_change_proposals_pending"`,
    );
    await queryRunner.query(
      `ALTER TABLE "profile_change_proposals" DROP COLUMN IF EXISTS "origin"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assistant_messages" DROP COLUMN IF EXISTS "note"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "assistant_usage"`);
  }
}
