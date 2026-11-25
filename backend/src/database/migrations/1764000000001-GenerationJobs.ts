import type { MigrationInterface, QueryRunner } from 'typeorm';

export class GenerationJobs1764000000001 implements MigrationInterface {
  name = 'GenerationJobs1764000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "generation_jobs" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "type" varchar(40) NOT NULL
          CHECK ("type" IN ('parse_upload', 'analyze_jd', 'tailor_resume', 'regenerate_section')),
        "status" varchar(20) NOT NULL DEFAULT 'queued'
          CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed')),
        "subject_id" uuid NULL,
        "input" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "result" jsonb NULL,
        "error_code" varchar(60) NULL,
        "progress" varchar(60) NULL,
        "counts_toward_quota" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "started_at" timestamptz NULL,
        "finished_at" timestamptz NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_generation_jobs_user_created" ON "generation_jobs" ("user_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_generation_jobs_active" ON "generation_jobs" ("status") WHERE "status" IN ('queued', 'running')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "generation_jobs"`);
  }
}
