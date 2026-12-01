import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Profile Assistant: conversations, messages and change proposals (specs/002-profile-assistant/data-model.md). */
export class ProfileAssistant1764000000008 implements MigrationInterface {
  name = 'ProfileAssistant1764000000008';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "assistant_conversations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "job_description_id" uuid NULL REFERENCES "job_descriptions"("id") ON DELETE CASCADE,
        "sdk_history" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "declined_keywords" text[] NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_assistant_conversations_general" ON "assistant_conversations" ("user_id") WHERE "job_description_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_assistant_conversations_job" ON "assistant_conversations" ("user_id", "job_description_id") WHERE "job_description_id" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "assistant_messages" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "conversation_id" uuid NOT NULL REFERENCES "assistant_conversations"("id") ON DELETE CASCADE,
        "role" varchar(10) NOT NULL CHECK ("role" IN ('user', 'assistant')),
        "text" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_assistant_messages_conversation" ON "assistant_messages" ("conversation_id", "created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "profile_change_proposals" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "conversation_id" uuid NOT NULL REFERENCES "assistant_conversations"("id") ON DELETE CASCADE,
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "type" varchar(30) NOT NULL CHECK ("type" IN ('add_skill', 'remove_skill', 'add_bullet', 'add_certification')),
        "payload" jsonb NOT NULL,
        "source_message_ids" uuid[] NOT NULL DEFAULT '{}',
        "status" varchar(10) NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'applied', 'rejected', 'failed')),
        "error_code" varchar(60) NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "decided_at" timestamptz NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_profile_change_proposals_conversation" ON "profile_change_proposals" ("conversation_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_profile_change_proposals_user" ON "profile_change_proposals" ("user_id")`,
    );
    // Quota counts the user's assistant messages per day.
    await queryRunner.query(
      `CREATE INDEX "idx_assistant_messages_created" ON "assistant_messages" ("created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "profile_change_proposals"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "assistant_messages"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "assistant_conversations"`);
  }
}
