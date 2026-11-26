import type { MigrationInterface, QueryRunner } from 'typeorm';

export class JobDescriptions1764000000004 implements MigrationInterface {
  name = 'JobDescriptions1764000000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "job_descriptions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "title" varchar(160) NULL,
        "company" varchar(160) NULL,
        "url" varchar(1000) NULL,
        "raw_text" text NOT NULL CHECK (char_length("raw_text") BETWEEN 50 AND 30000),
        "text_hash" char(64) NOT NULL,
        "analysis" jsonb NULL,
        "analysis_status" varchar(10) NOT NULL DEFAULT 'pending'
          CHECK ("analysis_status" IN ('pending', 'running', 'done', 'failed')),
        "analysis_error" varchar(60) NULL,
        "analyzed_at" timestamptz NULL,
        "model" varchar(60) NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_job_descriptions_user_hash" UNIQUE ("user_id", "text_hash")
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_job_descriptions_user_created" ON "job_descriptions" ("user_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "job_descriptions"`);
  }
}
