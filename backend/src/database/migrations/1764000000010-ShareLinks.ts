import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Public share links for tailored resumes, plus a per-view log. */
export class ShareLinks1764000000010 implements MigrationInterface {
  name = 'ShareLinks1764000000010';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "share_links" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "tailored_resume_id" uuid NOT NULL REFERENCES "tailored_resumes"("id") ON DELETE CASCADE,
        "token" varchar(64) NOT NULL,
        "password" varchar(100) NULL,
        "hide_contact" boolean NOT NULL DEFAULT false,
        "expires_at" timestamptz NULL,
        "revoked_at" timestamptz NULL,
        "view_count" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`
      CREATE TABLE "share_views" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "share_link_id" uuid NOT NULL REFERENCES "share_links"("id") ON DELETE CASCADE,
        "ip" varchar(64) NULL,
        "viewed_at" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "share_views"`);
  }
}
