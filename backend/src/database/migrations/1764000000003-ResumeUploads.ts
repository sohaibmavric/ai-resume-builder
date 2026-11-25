import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ResumeUploads1764000000003 implements MigrationInterface {
  name = 'ResumeUploads1764000000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "resume_uploads" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "original_filename" varchar(255) NOT NULL,
        "mime_type" varchar(100) NOT NULL,
        "size_bytes" integer NOT NULL CHECK ("size_bytes" > 0),
        "sha256" char(64) NOT NULL,
        "storage_key" varchar(200) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'uploaded'
          CHECK ("status" IN ('uploaded', 'parsing', 'parsed', 'merged', 'failed', 'discarded')),
        "extracted_text" text NOT NULL,
        "draft" jsonb NULL,
        "error_code" varchar(60) NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "parsed_at" timestamptz NULL,
        "merged_at" timestamptz NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX "idx_resume_uploads_user_created" ON "resume_uploads" ("user_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "resume_uploads"`);
  }
}
