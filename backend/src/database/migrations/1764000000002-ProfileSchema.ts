import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Master profile (one per user) and its sections. See specs/001-ai-resume-builder/data-model.md. */
export class ProfileSchema1764000000002 implements MigrationInterface {
  name = 'ProfileSchema1764000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "profiles" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
        "full_name" varchar(120) NULL,
        "headline" varchar(200) NULL,
        "email" varchar(254) NULL,
        "phone" varchar(40) NULL,
        "location" varchar(120) NULL,
        "links" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "section_order" jsonb NOT NULL DEFAULT '["summary","experience","skills","education","projects","certifications"]'::jsonb,
        "version" integer NOT NULL DEFAULT 1,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE "profile_summaries" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "label" varchar(80) NOT NULL,
        "text" varchar(1200) NOT NULL,
        "is_default" boolean NOT NULL DEFAULT false,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_profile_summaries_default" ON "profile_summaries" ("profile_id") WHERE "is_default"`,
    );

    await queryRunner.query(`
      CREATE TABLE "experiences" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "company" varchar(160) NOT NULL,
        "title" varchar(160) NOT NULL,
        "location" varchar(120) NULL,
        "employment_type" varchar(40) NULL,
        "start_date" date NOT NULL,
        "end_date" date NULL,
        "date_precision" varchar(5) NOT NULL DEFAULT 'month' CHECK ("date_precision" IN ('month', 'year')),
        "is_current" boolean NOT NULL DEFAULT false,
        "description" text NULL,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_experiences_current" CHECK (("is_current" AND "end_date" IS NULL) OR (NOT "is_current" AND "end_date" IS NOT NULL)),
        CONSTRAINT "chk_experiences_dates" CHECK ("end_date" IS NULL OR "end_date" >= "start_date")
      )`);

    await queryRunner.query(`
      CREATE TABLE "experience_bullets" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "experience_id" uuid NOT NULL REFERENCES "experiences"("id") ON DELETE CASCADE,
        "text" varchar(500) NOT NULL,
        "metrics" jsonb NULL,
        "skills_used" text[] NOT NULL DEFAULT '{}',
        "position" integer NOT NULL DEFAULT 0
      )`);

    await queryRunner.query(`
      CREATE TABLE "educations" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "institution" varchar(200) NOT NULL,
        "degree" varchar(160) NULL,
        "field_of_study" varchar(160) NULL,
        "start_date" date NULL,
        "end_date" date NULL,
        "grade" varchar(40) NULL,
        "honors" text NULL,
        "details" text[] NOT NULL DEFAULT '{}',
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE "skills" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "name" varchar(80) NOT NULL,
        "normalized_name" varchar(80) NOT NULL,
        "category" varchar(20) NOT NULL CHECK ("category" IN ('technical', 'tool', 'soft', 'language', 'domain')),
        "proficiency" varchar(20) NULL CHECK ("proficiency" IN ('beginner', 'intermediate', 'advanced', 'expert')),
        "years" numeric(3,1) NULL,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "uq_skills_profile_name" UNIQUE ("profile_id", "normalized_name")
      )`);

    await queryRunner.query(`
      CREATE TABLE "certifications" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "name" varchar(200) NOT NULL,
        "issuer" varchar(160) NULL,
        "issue_date" date NULL,
        "expiry_date" date NULL,
        "credential_id" varchar(120) NULL,
        "url" varchar(500) NULL,
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE "projects" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "name" varchar(160) NOT NULL,
        "role" varchar(120) NULL,
        "url" varchar(500) NULL,
        "start_date" date NULL,
        "end_date" date NULL,
        "description" text NULL,
        "bullets" text[] NOT NULL DEFAULT '{}',
        "skills_used" text[] NOT NULL DEFAULT '{}',
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE "profile_items" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
        "type" varchar(20) NOT NULL CHECK ("type" IN ('award', 'publication', 'volunteer', 'custom')),
        "section_title" varchar(80) NULL,
        "title" varchar(200) NOT NULL,
        "subtitle" varchar(200) NULL,
        "date" date NULL,
        "end_date" date NULL,
        "url" varchar(500) NULL,
        "description" text NULL,
        "bullets" text[] NOT NULL DEFAULT '{}',
        "position" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "chk_profile_items_custom_title" CHECK ("type" <> 'custom' OR "section_title" IS NOT NULL)
      )`);

    for (const table of [
      'profile_summaries',
      'experiences',
      'educations',
      'skills',
      'certifications',
      'projects',
      'profile_items',
    ]) {
      await queryRunner.query(
        `CREATE INDEX "idx_${table}_profile" ON "${table}" ("profile_id", "position")`,
      );
    }
    await queryRunner.query(
      `CREATE INDEX "idx_experience_bullets_experience" ON "experience_bullets" ("experience_id", "position")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      'profile_items',
      'projects',
      'certifications',
      'skills',
      'educations',
      'experience_bullets',
      'experiences',
      'profile_summaries',
      'profiles',
    ]) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }
}
