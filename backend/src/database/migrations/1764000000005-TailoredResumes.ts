import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Tailored resumes and their immutable revisions (data-model.md). */
export class TailoredResumes1764000000005 implements MigrationInterface {
  name = 'TailoredResumes1764000000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "tailored_resumes" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "job_description_id" uuid NOT NULL REFERENCES "job_descriptions"("id") ON DELETE RESTRICT,
        "name" varchar(160) NOT NULL,
        "application_status" varchar(20) NOT NULL DEFAULT 'draft'
          CHECK ("application_status" IN ('draft', 'applied', 'interviewing', 'offer', 'rejected')),
        "target_pages" smallint NOT NULL CHECK ("target_pages" IN (1, 2)),
        "current_revision_id" uuid NULL,
        "revision_count" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_tailored_resumes_user_updated" ON "tailored_resumes" ("user_id", "updated_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tailored_resumes_jd" ON "tailored_resumes" ("job_description_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "resume_revisions" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "tailored_resume_id" uuid NOT NULL REFERENCES "tailored_resumes"("id") ON DELETE CASCADE,
        "revision_number" integer NOT NULL,
        "source" varchar(30) NOT NULL
          CHECK ("source" IN ('ai_generate', 'section_regenerate', 'user_edit', 'design_change', 'duplicate')),
        "content" jsonb NOT NULL,
        "design" jsonb NOT NULL,
        "score_before" smallint NOT NULL CHECK ("score_before" BETWEEN 0 AND 100),
        "score_after" smallint NOT NULL CHECK ("score_after" BETWEEN 0 AND 100),
        "keyword_report" jsonb NOT NULL,
        "ats_report" jsonb NOT NULL,
        "guardrail_report" jsonb NOT NULL,
        "profile_version" integer NOT NULL,
        "page_count" smallint NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_resume_revisions_number" UNIQUE ("tailored_resume_id", "revision_number")
      )`);

    await queryRunner.query(`
      ALTER TABLE "tailored_resumes"
        ADD CONSTRAINT "fk_tailored_resumes_current_revision"
        FOREIGN KEY ("current_revision_id") REFERENCES "resume_revisions"("id") ON DELETE SET NULL`);

    // Revisions are immutable history: forbid UPDATE at the database level, not only in code.
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION resume_revisions_immutable() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'resume_revisions rows are immutable';
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(`
      CREATE TRIGGER "trg_resume_revisions_immutable" BEFORE UPDATE ON "resume_revisions"
        FOR EACH ROW EXECUTE FUNCTION resume_revisions_immutable()`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_resume_revisions_immutable" ON "resume_revisions"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS resume_revisions_immutable()`,
    );
    await queryRunner.query(
      `ALTER TABLE "tailored_resumes" DROP CONSTRAINT IF EXISTS "fk_tailored_resumes_current_revision"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "resume_revisions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "tailored_resumes"`);
  }
}
