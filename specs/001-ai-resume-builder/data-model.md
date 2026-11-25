# Data Model: AI Resume Builder (001)

PostgreSQL 16 via TypeORM 1.x. All tables: `id uuid PK default gen_random_uuid()`, `created_at timestamptz`,
`updated_at timestamptz` (unless noted). All user-owned tables carry `user_id uuid NOT NULL FK users ON
DELETE CASCADE` (directly or via parent) and every repository query filters by `user_id` (Constitution VI).
Every change ships as a reversible migration; `synchronize: false`.

## Entity overview

```text
users 1─* sessions
users 1─1 profiles 1─* profile_summaries
                   1─* experiences 1─* experience_bullets
                   1─* educations
                   1─* skills
                   1─* certifications
                   1─* projects
                   1─* profile_items          (award | publication | volunteer | custom)
users 1─* resume_uploads
users 1─* job_descriptions 1─* tailored_resumes 1─* resume_revisions
users 1─* generation_jobs
```

## users
| column | type | rules |
|---|---|---|
| email | citext UNIQUE NOT NULL | lowercased, RFC-valid |
| password_hash | text NOT NULL | argon2id |
| password_changed_at | timestamptz | used to reject older access tokens |
| deleted_at | — | not used: deletion is hard delete (FR-007) |

## sessions
| column | type | rules |
|---|---|---|
| user_id | uuid FK | cascade |
| current_token_hash | text NOT NULL | argon2id of refresh secret |
| previous_token_hash | text NULL | for reuse detection |
| expires_at | timestamptz NOT NULL | sliding 7 days |
| revoked_at | timestamptz NULL | set on logout / reuse / password change |
| user_agent | varchar(255) NULL | truncated, display only |
| last_used_at | timestamptz | |

Index: `(user_id) WHERE revoked_at IS NULL`.
State: `active → rotated (same row, new hash) → revoked | expired`. Reuse of `previous_token_hash` → revoke.

## profiles (1:1 user)
| column | type | rules |
|---|---|---|
| user_id | uuid UNIQUE FK | |
| full_name | varchar(120) | required before first generation |
| headline | varchar(200) NULL | |
| email, phone | varchar NULL | contact (shown on resume) |
| location | varchar(120) NULL | "City, Region, Country" |
| links | jsonb NOT NULL default `[]` | `[{label, url}]`, url must be http(s) |
| section_order | jsonb NOT NULL | default `["summary","experience","skills","education","projects","certifications"]` |
| version | int NOT NULL | optimistic lock (incremented on any profile write) |

## profile_summaries
`profile_id FK`, `label varchar(80)` (e.g. "Backend focus"), `text text (≤ 1200 chars)`, `is_default bool`,
`position int`. At most one default per profile (partial unique index).

## experiences
| column | type | rules |
|---|---|---|
| profile_id | uuid FK | cascade |
| company | varchar(160) NOT NULL | |
| title | varchar(160) NOT NULL | |
| location | varchar(120) NULL | |
| employment_type | varchar(40) NULL | full-time, contract, … |
| start_date | date NOT NULL | stored as first of month when only month known |
| end_date | date NULL | NULL iff `is_current` |
| date_precision | enum(`month`,`year`) | rendering precision |
| is_current | bool | CHECK `(is_current AND end_date IS NULL) OR (NOT is_current AND end_date IS NOT NULL)` |
| description | text NULL | optional role context |
| position | int | ordering |

CHECK `end_date IS NULL OR end_date >= start_date`.

## experience_bullets
`experience_id FK cascade`, `text text NOT NULL (≤ 500)`, `metrics jsonb NULL` (`[{value, unit, context}]`,
user-entered facts), `skills_used text[]` (normalized terms), `position int`.

## educations
`institution varchar(200)`, `degree varchar(160) NULL`, `field_of_study varchar(160) NULL`,
`start_date date NULL`, `end_date date NULL`, `grade varchar(40) NULL`, `honors text NULL`,
`details text[]`, `position int`.

## skills
`name varchar(80)`, `normalized_name varchar(80)` (lowercase + synonym-mapped), `category enum(technical,
tool, soft, language, domain)`, `proficiency enum(beginner, intermediate, advanced, expert) NULL`,
`years numeric(3,1) NULL`, `position int`. UNIQUE `(profile_id, normalized_name)`.

## certifications
`name varchar(200)`, `issuer varchar(160) NULL`, `issue_date date NULL`, `expiry_date date NULL`,
`credential_id varchar(120) NULL`, `url varchar(500) NULL`, `position int`.

## projects
`name varchar(160)`, `role varchar(120) NULL`, `url varchar(500) NULL`, `start_date/end_date date NULL`,
`description text NULL`, `bullets text[]`, `skills_used text[]`, `position int`.

## profile_items (generic sections)
`type enum(award, publication, volunteer, custom)`, `section_title varchar(80)` (required for `custom`),
`title varchar(200)`, `subtitle varchar(200) NULL` (issuer/publisher/organization), `date date NULL`,
`end_date date NULL`, `url varchar(500) NULL`, `description text NULL`, `bullets text[]`, `position int`.

## resume_uploads
| column | type | rules |
|---|---|---|
| user_id | uuid FK | |
| original_filename | varchar(255) | display only, sanitized |
| mime_type | varchar(100) | sniffed, `application/pdf` or DOCX |
| size_bytes | int | ≤ 10 485 760 |
| sha256 | char(64) | duplicate-upload hint |
| storage_key | varchar(200) | random UUID path in private storage |
| status | enum | `uploaded → parsing → parsed → merged` ; `parsing → failed` ; `parsed → discarded` |
| extracted_text | text NULL | PII; never logged |
| draft | jsonb NULL | `ProfileDraft` (contracts/agents.md) |
| merge_plan | jsonb NULL | computed decisions: added / duplicate / conflict |
| error_code | varchar(60) NULL | `UNSUPPORTED_TYPE`, `TOO_LARGE`, `ENCRYPTED`, `NO_TEXT`, `AI_FAILED` |

## job_descriptions
| column | type | rules |
|---|---|---|
| user_id | uuid FK | |
| title, company | varchar(160) NULL | |
| url | varchar(1000) NULL | http(s) only; never fetched server-side (no SSRF) |
| raw_text | text NOT NULL | 50–30 000 chars (warn < 50 words) |
| text_hash | char(64) | UNIQUE `(user_id, text_hash)` for duplicate detection |
| analysis | jsonb NULL | `JdAnalysis` |
| analysis_status | enum(`pending`,`running`,`done`,`failed`) | |
| analyzed_at | timestamptz NULL | |
| model | varchar(60) NULL | provenance |

## tailored_resumes
| column | type | rules |
|---|---|---|
| user_id | uuid FK | |
| job_description_id | uuid FK `ON DELETE RESTRICT` | JD deletion blocked while resumes exist (UI offers cascade) |
| name | varchar(160) | default `"{Company} – {Role}"` |
| application_status | enum(draft, applied, interviewing, offer, rejected) | default draft |
| target_pages | smallint CHECK in (1,2) | |
| current_revision_id | uuid NULL FK resume_revisions | |
| revision_count | int | |

Indexes: `(user_id, updated_at DESC)`, trigram GIN on `name` + JD company/title via search view for FR-071.

## resume_revisions (immutable)
| column | type | rules |
|---|---|---|
| tailored_resume_id | uuid FK cascade | |
| revision_number | int | UNIQUE `(tailored_resume_id, revision_number)` |
| source | enum(ai_generate, section_regenerate, user_edit, design_change, duplicate) | |
| content | jsonb NOT NULL | `ResumeContent` (contracts/agents.md) — all text + source refs + locks |
| design | jsonb NOT NULL | `DesignSettings` |
| score_before | smallint | 0–100 (profile vs JD at generation) |
| score_after | smallint | 0–100 (this content vs JD) |
| keyword_report | jsonb | matched / missing / placement |
| ats_report | jsonb | deterministic checks + recommendations |
| guardrail_report | jsonb | reverted items + reasons |
| profile_version | int | profile.version used |
| page_count | smallint NULL | from last render |

No UPDATE ever issued on this table (repository exposes insert/read only). Re-download renders from the
stored `content` + `design`, so older versions stay stable after profile edits (US5-4).

## generation_jobs
`user_id FK`, `type enum(parse_upload, analyze_jd, tailor_resume, regenerate_section)`,
`status enum(queued, running, succeeded, failed)`, `subject_id uuid` (upload/JD/resume id),
`input jsonb`, `result jsonb NULL` (ids only), `error_code varchar(60) NULL`, `started_at`, `finished_at`.
Index `(user_id, created_at)` for daily quota (FR-005). On boot: `running` older than 180 s → `failed`.

## Value objects (JSON, defined as zod in code)

- **DesignSettings**: `{ templateId, themeId, fontId, fontSizePt (9–12, step 0.5), marginsIn (0.5–1.0),
  lineHeight (1.1–1.5), sectionOrder: SectionKey[], pageSize: 'letter'|'a4' }`.
- **Catalog** (code constants, not DB): templates (id, name, atsSafe, description), themes (id, name, accent,
  accentMuted), fonts (id, family, category serif/sans, atsSafe, files).

## Deletion & export
- `DELETE /me`: transaction deletes user (cascades all rows), then storage files by `storage_key`
  (best-effort with retry log, no PII in log).
- `GET /me/export`: JSON of all rows for the user (excluding hashes) + upload file list with download links.
