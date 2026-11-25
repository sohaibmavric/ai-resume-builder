---
description: "Task list for 001 AI Resume Builder"
---

# Tasks: AI Resume Builder

**Input**: Design documents from `specs/001-ai-resume-builder/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/openapi.yaml, contracts/agents.md

**Tests**: REQUIRED (Constitution IV — test-first). Within each story, write tests first and confirm they
fail before implementing. All AI calls in tests use `FakeAgentRunner`; integration tests use testcontainers
PostgreSQL with real migrations.

**Organization**: Grouped by user story. Core JWT auth lives in Foundational because every story needs it;
US6 phase covers the remaining account/data-ownership features.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallelizable (different files, no dependency on incomplete tasks)
- Paths: `backend/src/`, `backend/test/`, `web/src/`, `web/e2e/`

---

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Create root `docker-compose.yml` (postgres:16, volume, healthcheck, port 5432, db `resume_builder`) and root `README.md` linking quickstart
- [X] T002 Scaffold NestJS 12 app in `backend/` (TS strict, `tsconfig.json` strict + noUncheckedIndexedAccess, ESLint + Prettier, Jest config with `test`, `test:int`, `test:ats` projects) and `backend/.env.example` (no real values)
- [X] T003 [P] Scaffold Next.js 16 App Router app in `web/` (TypeScript, Tailwind, ESLint, Jest/RTL, Playwright config `web/playwright.config.ts`) and `web/.env.example`
- [X] T004 [P] Install backend deps per plan (typeorm, pg, @nestjs/typeorm, @nestjs/jwt, passport-jwt, argon2, @nestjs/throttler, class-validator, class-transformer, @nestjs/swagger, @openai/agents, zod, pdfjs-dist, mammoth, file-type, handlebars, playwright, pdf-lib, @fontsource fonts, testcontainers) in `backend/package.json`
- [X] T005 [P] Install web deps (@tanstack/react-query, react-hook-form, zod, @hookform/resolvers, openapi-typescript) and add `gen:api` script generating `web/src/lib/api/schema.d.ts` from `specs/001-ai-resume-builder/contracts/openapi.yaml`

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ No user story work starts until this phase is complete.**

- [X] T006 Typed config module with zod-validated env (DATABASE_URL, JWT_ACCESS_SECRET, JWT_ACCESS_TTL, REFRESH_TTL_DAYS, OPENAI_API_KEY, AI_MODEL_*, AI_FAKE, STORAGE_DIR, CORS_ORIGIN, AI_DAILY_QUOTA) in `backend/src/config/`
- [X] T007 TypeORM DataSource for app + CLI (`synchronize:false`, migrations glob, snake_case naming strategy) in `backend/src/database/data-source.ts` and `migration:generate|run|revert|verify` scripts in `backend/package.json`
- [X] T008 Global error filter mapping to `Error` schema (`statusCode, code, message, details`), validation pipe (whitelist, forbidNonWhitelisted, transform), request-id + PII-safe logger (redacts bodies, emails, tokens) in `backend/src/common/`
- [X] T009 Integration test harness: testcontainers Postgres, run migrations, Nest app factory, auth helper in `backend/test/integration/setup.ts`
- [X] T010 Migration `InitUsersSessions` (users with citext email, sessions) — reversible — in `backend/src/database/migrations/`
- [X] T011 [P] User entity + UsersRepository (`findByEmail`, `create`) in `backend/src/users/`
- [X] T012 [P] Session entity + SessionsRepository in `backend/src/auth/sessions/`
- [X] T013 Write failing integration tests for register/login/refresh rotation/reuse detection/logout (`backend/test/integration/auth.int-spec.ts`) per openapi `/auth/*`
- [X] T014 PasswordService (argon2id hash/verify, min-length + common-password denylist `backend/src/auth/common-passwords.txt`) in `backend/src/auth/password.service.ts` with unit tests
- [X] T015 TokenService (access JWT `{sub,sid}` 15 min; refresh `"<sid>.<secret>"`; argon2 hash; rotation with previous-hash reuse detection → revoke) in `backend/src/auth/token.service.ts` with unit tests
- [X] T016 AuthService + AuthController (`register`, `login`, `refresh`, `logout`; refresh cookie `rt` httpOnly/Secure/SameSite=Strict/Path=/api/v1/auth; `X-Requested-With: fetch` check) in `backend/src/auth/`
- [X] T017 JwtStrategy + global `JwtAuthGuard` with `@Public()` decorator and `@CurrentUser()` param decorator; reject tokens issued before `password_changed_at` in `backend/src/auth/` and `backend/src/common/decorators/`
- [X] T018 Throttler config (login 5/min, register 3/min, default 120/min) in `backend/src/app.module.ts`
- [X] T019 Swagger at `/api/docs`, CORS for `CORS_ORIGIN` with credentials, helmet, global prefix `/api/v1` in `backend/src/main.ts`
- [ ] T020 [P] Jobs module: migration + entity `generation_jobs`, JobsService (enqueue, in-process async runner with handler registry, 180 s timeout, fail stale on boot, daily quota check → 429), `GET /jobs/:id` (user-scoped) in `backend/src/jobs/` with unit + integration tests
- [ ] T021 [P] AI ports: `AgentRunner` interface, `OpenAiAgentRunner` (wraps `@openai/agents` `run()`, per-agent model from config, retries on 5xx/timeouts), `FakeAgentRunner` (fixture lookup by agent name) selected by `AI_FAKE`; AiModule in `backend/src/ai/ports/`
- [ ] T022 [P] Storage: `StoragePort` + `LocalDiskStorageAdapter` (random UUID keys under STORAGE_DIR, path traversal safe) in `backend/src/storage/` with unit tests
- [ ] T023 [P] Matching normalizer + synonym map (`backend/src/matching/normalizer.ts`, `backend/src/matching/synonyms.json`) with unit tests
- [X] T024 [P] Web: API client with in-memory access token, silent refresh on 401 (single-flight), `credentials:'include'`, typed from generated schema; QueryClient provider; AuthContext in `web/src/lib/api/client.ts`, `web/src/lib/auth/`
- [X] T025 [P] Web: login + register pages and protected `(app)` layout with nav and redirect-if-unauthenticated in `web/src/app/(auth)/` and `web/src/app/(app)/layout.tsx`

**Checkpoint**: user can register/login in the web app; jobs, AI port, storage ready.

---

## Phase 3: User Story 6 — Account security & data ownership (P1)

**Goal**: change password, logout-all, export, delete account; cross-user isolation proven.
**Independent Test**: register → change password (other sessions revoked) → export JSON → delete → login fails.

- [ ] T026 [P] [US6] Failing integration tests for `PATCH /auth/password`, `POST /auth/logout-all`, `GET /me`, `GET /me/export`, `DELETE /me` in `backend/test/integration/account.int-spec.ts`
- [ ] T027 [US6] Implement password change (verify current, update hash + `password_changed_at`, revoke other sessions, issue new session) in `backend/src/auth/auth.service.ts`
- [ ] T028 [US6] MeController + AccountService: `GET /me`, export (all user rows, no hashes, upload list), delete (password confirm, transactional cascade, then storage cleanup) in `backend/src/users/`
- [ ] T029 [P] [US6] Reusable cross-user isolation test helper (user B gets 404 on user A's resources) in `backend/test/integration/helpers/isolation.ts`
- [ ] T030 [P] [US6] Web settings page: change password, logout everywhere, export download, delete account with confirm in `web/src/app/(app)/settings/page.tsx`

**Checkpoint**: US6 independently testable.

---

## Phase 4: User Story 1 — Master profile from upload or manual entry (P1)

**Goal**: structured master profile; AI parse of PDF/DOCX into reviewable draft; dedup merge.
**Independent Test**: upload fixture resume → review → confirm → profile matches; re-upload → no duplicates.

### Tests (write first)
- [ ] T031 [P] [US1] Fixtures: `backend/test/fixtures/resumes/` (sample-swe.pdf, sample-swe.docx, scanned.pdf, encrypted.pdf, fake.pdf.exe) and `backend/test/fixtures/agents/resume-parser.json`
- [ ] T032 [P] [US1] Failing integration tests for profile CRUD per section, reorder, If-Match conflict, isolation in `backend/test/integration/profile.int-spec.ts`
- [ ] T033 [P] [US1] Failing integration tests for upload flow (202 → job → parsed draft; confirm; discard; reparse; 413/415; NO_TEXT; ENCRYPTED; file download; delete) in `backend/test/integration/uploads.int-spec.ts`
- [ ] T034 [P] [US1] Failing unit tests for ProfileMergeService (experience/education/skill/cert/project keys, added/duplicate/conflict) in `backend/src/uploads/profile-merge.service.spec.ts`

### Implementation
- [ ] T035 [US1] Migration `ProfileSchema` (profiles, profile_summaries, experiences, experience_bullets, educations, skills, certifications, projects, profile_items with CHECKs, partial unique default summary, unique skill normalized name) — reversible — in `backend/src/database/migrations/`
- [ ] T036 [P] [US1] Profile entities in `backend/src/profile/entities/`
- [ ] T037 [P] [US1] Profile DTOs per section with class-validator (lengths, dates, URL http(s) only) in `backend/src/profile/dto/`
- [ ] T038 [US1] ProfileRepository (aggregate load, user-scoped section repos) and ProfileService (get-or-create, section CRUD, reorder, version bump, completeness score) in `backend/src/profile/`
- [ ] T039 [US1] ProfileController routes `/profile`, `/profile/:section`, `/profile/:section/:id`, `/profile/:section/reorder` in `backend/src/profile/profile.controller.ts`
- [ ] T040 [US1] Migration + entity `resume_uploads` in `backend/src/database/migrations/` and `backend/src/uploads/entities/`
- [ ] T041 [P] [US1] TextExtractor (file-type sniff, pdfjs-dist / mammoth, encrypted + <200 chars detection → error codes) in `backend/src/uploads/text-extractor.ts` with unit tests
- [ ] T042 [P] [US1] Zod `ProfileDraft` schema + ResumeParserAgent (prompt `backend/src/ai/prompts/resume-parser.md` from resume-section-builder skill + extraction rules) in `backend/src/ai/schemas/profile-draft.ts`, `backend/src/ai/agents/resume-parser.agent.ts`
- [ ] T043 [US1] ProfileMergeService (computes mergePlan; applies decisions transactionally) in `backend/src/uploads/profile-merge.service.ts`
- [ ] T044 [US1] UploadsService + parse job handler + UploadsController (multipart ≤10 MB, list/get/confirm/discard/reparse/file/delete) in `backend/src/uploads/`
- [ ] T045 [P] [US1] Web profile editor: section forms (react-hook-form + zod), add/edit/delete/reorder, completeness meter in `web/src/app/(app)/profile/` and `web/src/components/profile/`
- [ ] T046 [P] [US1] Web upload + import review screen: dropzone, job polling, draft editor with low-confidence highlights, merge-plan decisions, confirm/discard in `web/src/app/(app)/profile/import/[uploadId]/page.tsx`
- [ ] T047 [US1] E2E: register → upload fixture → confirm → profile shows data in `web/e2e/profile-import.spec.ts`

**Checkpoint**: US1 independently testable (MVP slice 1).

---

## Phase 5: User Story 2 — JD-tailored ATS-friendly PDF (P1)

**Goal**: JD analysis + score, tailoring pipeline without fabrication, ATS report, PDF export with 5 ATS
templates, 8 themes, 8 fonts.
**Independent Test**: seeded profile + JD → generate → score up, 0 fabricated claims, PDF text fully extractable.

### Tests (write first)
- [ ] T048 [P] [US2] Fixtures: `backend/test/fixtures/jds/*.txt` (backend-engineer, product-manager, adversarial-missing-skills), agent fixtures `jd-analyzer.json`, `section-builder.json`, `bullet-writer.json` (incl. a fabricated-number and fabricated-skill case), `ats-optimizer.json`, `fact-check.json`
- [ ] T049 [P] [US2] Failing unit tests MatchScoreService (weights, synonyms, determinism, placement) in `backend/src/matching/match-score.service.spec.ts`
- [ ] T050 [P] [US2] Failing unit tests FabricationGuardrail (NUMBER_NOT_IN_SOURCE, SKILL_NOT_IN_PROFILE, UNKNOWN_PROPER_NOUN, FOREIGN_SOURCE_REF, UNKNOWN_ENTRY_ID; revert behavior) in `backend/src/ai/guardrails/fabrication.guardrail.spec.ts`
- [ ] T051 [P] [US2] Failing unit tests TailoringPipelineService with FakeAgentRunner (ids validated, facts copied from profile, guardrail reverts, gaps never in content) in `backend/src/ai/tailoring/tailoring-pipeline.service.spec.ts`
- [ ] T052 [P] [US2] Failing integration tests JD endpoints (create 202, duplicate 200, analysis, match, delete 409/cascade) and resume generation (202 → job → resume detail, quota 429, PDF download headers + filename) in `backend/test/integration/job-descriptions.int-spec.ts`, `backend/test/integration/resumes-generate.int-spec.ts`
- [ ] T053 [P] [US2] ATS round-trip suite: for each ATS template × theme × font render fixture ResumeContent → PDF → pdfjs text → assert headings, name, contact, dates, every bullet in order; subset on PR, full via `TEST_ATS_FULL=1` in `backend/test/ats/round-trip.ats-spec.ts`

### Implementation — analysis & scoring
- [ ] T054 [US2] Migration + entity `job_descriptions` (unique user+text_hash) in `backend/src/database/migrations/`, `backend/src/job-descriptions/entities/`
- [ ] T055 [P] [US2] Zod `JdAnalysis` + JdAnalyzerAgent (prompt `backend/src/ai/prompts/jd-analyzer.md` from resume-ats-optimizer Step 1) in `backend/src/ai/agents/jd-analyzer.agent.ts`
- [ ] T056 [US2] MatchScoreService + ProfileTextBuilder (profile → corpus with section placement) in `backend/src/matching/`
- [ ] T057 [US2] JobDescriptionsService + analyze job handler + controller (`/job-descriptions` CRUD, reanalyze, live match) in `backend/src/job-descriptions/`

### Implementation — rendering
- [ ] T058 [P] [US2] Catalog: 6 templates (5 atsSafe + creative flagged), 8 themes, 8 fonts, defaults in `backend/src/rendering/catalog.ts`; `GET /design/catalog` in `backend/src/rendering/design.controller.ts`
- [ ] T059 [US2] TemplateRenderer (Handlebars, partials, escaping, font-face from bundled woff2 as data URIs, theme CSS vars, design settings → CSS) in `backend/src/rendering/template-renderer.ts`
- [ ] T060 [P] [US2] ATS templates `classic`, `modern`, `compact`, `executive`, `minimal` (`template.hbs` + `style.css`, single column, standard headings, contact in body) in `backend/src/rendering/templates/`
- [ ] T061 [US2] PdfRenderer port + PlaywrightPdfRenderer (single pooled Chromium, setContent, page.pdf, page count via pdf-lib, metadata title/author/subject/keywords) + filename builder `Firstname_Lastname_Company_Role.pdf` in `backend/src/rendering/pdf/`
- [ ] T062 [US2] FormatChecks (standard headings, contact in body, extraction round-trip on produced PDF, date consistency, length) in `backend/src/matching/format-checks.ts`

### Implementation — tailoring
- [ ] T063 [US2] Migration + entities `tailored_resumes`, `resume_revisions` (insert-only repository) in `backend/src/database/migrations/`, `backend/src/resumes/entities/`
- [ ] T064 [P] [US2] Zod `SectionPlan`, `BulletRewrite`, `ResumeContent`, `DesignSettings` schemas in `backend/src/ai/schemas/`
- [ ] T065 [P] [US2] Prompts distilled from skills: `section-builder.md` (resume-section-builder), `bullet-writer.md` (resume-bullet-writer + ats keyword placement), `ats-optimizer.md` (resume-ats-optimizer), `fact-check.md`, shared `truthfulness-rules.md` in `backend/src/ai/prompts/`
- [ ] T066 [P] [US2] SectionBuilderAgent, BulletWriterAgent (with FactCheckAgent `outputGuardrails`), AtsOptimizerAgent, FactCheckAgent in `backend/src/ai/agents/`
- [ ] T067 [US2] FabricationGuardrail (deterministic rules per contracts/agents.md) in `backend/src/ai/guardrails/fabrication.guardrail.ts`
- [ ] T068 [US2] ContentAssembler (profile facts by id + AI text → ResumeContent, standard section titles) and ProfileDigest builder in `backend/src/ai/tailoring/`
- [ ] T069 [US2] PageFitService (render → count → font step-down → trim lowest relevance → condense older roles → record `omitted`, max 5 passes) in `backend/src/ai/tailoring/page-fit.service.ts`
- [ ] T070 [US2] TailoringPipelineService (steps 1–9 in plan) + `tailor_resume` job handler in `backend/src/ai/tailoring/`
- [ ] T071 [US2] ResumesService + ResumesController: `POST /resumes`, `GET /resumes`, `GET /resumes/:id`, `GET /resumes/:id/pdf` (current or `revisionId`) in `backend/src/resumes/`

### Implementation — web
- [ ] T072 [P] [US2] Web JD pages: paste form, list, detail with keyword chips by category, initial score gauge, gaps with "add to profile" link in `web/src/app/(app)/jobs/`
- [ ] T073 [P] [US2] Web generate flow: options (target pages, template/theme/font pickers from catalog), job progress, result view with before/after score, ATS report, guardrail notices, omitted items, PDF download in `web/src/app/(app)/resumes/[id]/page.tsx` and `web/src/components/resume/`
- [ ] T074 [US2] E2E (AI_FAKE): paste JD → generate → download PDF → assert filename + text contains headings in `web/e2e/tailor.spec.ts`

**Checkpoint**: MVP complete (US6 + US1 + US2).

---

## Phase 6: User Story 3 — Review and refine AI changes (P2)

**Independent Test**: reject/edit/lock bullets, regenerate section → locked/edited preserved, score updates.

- [ ] T075 [P] [US3] Failing integration tests for `PATCH /resumes/:id/bullets/:bulletId`, `PUT /resumes/:id/content` (If-Match 412, unverified flag), section regenerate in `backend/test/integration/resumes-edit.int-spec.ts`
- [ ] T076 [US3] RevisionService: apply bullet actions / content save → new immutable revision, recompute scores + FormatChecks, guardrail warn-mode → `unverified` in `backend/src/resumes/revision.service.ts`
- [ ] T077 [US3] Section regenerate job handler preserving locked items in `backend/src/ai/tailoring/section-regenerate.handler.ts`
- [ ] T078 [P] [US3] Web review UI: original vs rewritten diff per bullet, accept/reject/edit/lock, section regenerate, unverified warnings in `web/src/components/resume/review/`
- [ ] T079 [US3] E2E review flow in `web/e2e/review.spec.ts`

---

## Phase 7: User Story 4 — Design customization & live preview (P2)

**Independent Test**: switch all templates/themes/fonts; preview < 2 s and matches PDF; creative shows warning.

- [ ] T080 [P] [US4] Failing tests: `POST /resumes/:id/preview` returns HTML, `PUT /resumes/:id/design` creates design_change revision, design bounds validation in `backend/test/integration/design.int-spec.ts`
- [ ] T081 [P] [US4] Creative template (two-column, `atsSafe:false`, design rules from creative-portfolio-resume skill, still real text) in `backend/src/rendering/templates/creative/`
- [ ] T082 [US4] Preview + design endpoints in `backend/src/resumes/resumes.controller.ts`
- [ ] T083 [P] [US4] Web design panel (template gallery with ATS badges, theme swatches, font list, font size/margins/line-height sliders, drag section order) + sandboxed `srcdoc` iframe preview debounced 300 ms in `web/src/components/design/`
- [ ] T084 [US4] E2E design switching + creative warning in `web/e2e/design.spec.ts`

---

## Phase 8: User Story 5 — Versions & application tracking (P3)

**Independent Test**: 3 versions; search; compare; status update; old revision re-download unchanged.

- [ ] T085 [P] [US5] Failing integration tests: list search/filter, rename/status PATCH, duplicate, revisions list, compare, delete in `backend/test/integration/versions.int-spec.ts`
- [ ] T086 [US5] Search (name, JD company/title; pg_trgm migration) + PATCH + duplicate + revisions + delete in `backend/src/resumes/`
- [ ] T087 [US5] CompareService (section/bullet diff + score delta) in `backend/src/resumes/compare.service.ts`
- [ ] T088 [P] [US5] Web resumes list (search, status filter, status dropdown), duplicate/rename/delete, revision history, compare view in `web/src/app/(app)/resumes/`
- [ ] T089 [US5] E2E versions flow in `web/e2e/versions.spec.ts`

---

## Phase 9: Polish & Cross-Cutting

- [ ] T090 [P] Dashboard (profile completeness, recent resumes, JD list) in `web/src/app/(app)/dashboard/page.tsx`
- [ ] T091 [P] AI eval script for SC-002 / SC-004 / SC-005 against real API (manual) in `backend/scripts/eval-ai.ts`
- [ ] T092 [P] Backend + web Dockerfiles (multi-stage; backend includes Chromium deps) and CI workflow (lint, typecheck, unit, integration, ATS subset, migration verify, e2e) in `.github/workflows/ci.yml`
- [ ] T093 Security pass: isolation tests across all resources, log redaction check, upload fuzz cases, rate limits in `backend/test/integration/security.int-spec.ts`
- [ ] T094 Run quickstart.md validation end to end and update docs

---

## Dependencies & Execution Order

- Setup (T001–T005) → Foundational (T006–T025) → stories.
- US6 (Phase 3) depends only on Foundational.
- US1 (Phase 4) depends on Foundational.
- US2 (Phase 5) depends on US1 profile schema/service (T035–T038) for profile data; can start JD/matching/
  rendering tasks (T054–T062) in parallel with US1.
- US3, US4, US5 depend on US2 (resumes + revisions).
- Polish after desired stories.

### Parallel examples

- Foundational: T020, T021, T022, T023, T024, T025 in parallel after T019.
- US1: T031–T034 together; then T036 + T037 + T041 + T042 in parallel; web T045 + T046 in parallel with backend.
- US2: T048–T053 together; T055, T058, T060, T064, T065, T066 in parallel; web T072 + T073 in parallel.

## Implementation Strategy

1. **MVP (this session)**: Phases 1–5 (Setup, Foundational, US6, US1, US2). Validate with quickstart steps 1–3.
2. **Increment 2**: US3 + US4. **Increment 3**: US5 + Polish.
3. Each phase ends at a checkpoint where its story is independently demonstrable.
