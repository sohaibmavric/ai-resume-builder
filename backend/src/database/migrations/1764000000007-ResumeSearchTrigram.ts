import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Trigram indexes so ILIKE '%term%' search over resume names and job titles/companies stays fast (FR-071). */
export class ResumeSearchTrigram1764000000007 implements MigrationInterface {
  name = 'ResumeSearchTrigram1764000000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pg_trgm"`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_tailored_resumes_name_trgm" ON "tailored_resumes" USING gin ("name" gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_job_descriptions_title_trgm" ON "job_descriptions" USING gin ("title" gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_job_descriptions_company_trgm" ON "job_descriptions" USING gin ("company" gin_trgm_ops)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_job_descriptions_company_trgm"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_job_descriptions_title_trgm"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_tailored_resumes_name_trgm"`,
    );
    // The extension stays installed: other objects may use it.
  }
}
