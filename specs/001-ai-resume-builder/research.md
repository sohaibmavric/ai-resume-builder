# Research: AI Resume Builder (001)

All Technical Context unknowns resolved. Versions checked against npm on 2026-11-25.

## R1. Runtime & framework versions

- **Decision**: Node.js 24 LTS; NestJS 12.x; TypeORM 1.1.x + `@nestjs/typeorm` 12; PostgreSQL 16; Next.js 16
  (App Router); zod 4; `@openai/agents` 0.22.x; Playwright 1.65.
- **Rationale**: Latest stable lines at planning time; Node 24 is installed locally and LTS.
- **Alternatives**: NestJS 11 / Next 15 (owner's earlier suggestion) — older majors, no benefit for greenfield.

## R2. Agent orchestration pattern (OpenAI Agents SDK)

- **Decision**: **Code-orchestrated pipeline**. A NestJS `TailoringPipelineService` calls specialist agents
  in sequence/parallel via `run(agent, input)`; each agent has a zod `outputType`. No LLM "manager" agent
  decides control flow.
- **Rationale**: Deterministic order, easy to unit-test with a mocked `AgentRunner`, parallel bullet
  rewriting per role, predictable cost/latency (SC-006). Handoffs/agents-as-tools add non-determinism with
  no product benefit here.
- **Alternatives**: Orchestrator agent with `agent.asTool()` — kept as a future option behind the same
  `AgentService` port; handoffs — not suitable (no conversation hand-over in this flow).

## R3. No-fabrication enforcement (Constitution I)

- **Decision**: Three layers.
  1. **Structural**: the LLM never emits structured facts. Agents return *IDs* of selected profile entries
     plus free text only for summary and bullets. Company, title, dates, location, degree, institution,
     certification names, and skill names are copied by code from the profile.
  2. **Deterministic `FabricationGuardrail`** (pure TS, unit-tested): for each rewritten bullet/summary,
     (a) every number/percent/currency/time quantity must appear in the referenced source text;
     (b) every term matching the skills lexicon (JD keywords ∪ known-tech dictionary) must exist in the
     profile's skills or the referenced source bullets; (c) every `sourceBulletIds` entry must belong to
     the same profile entry; (d) no organization/proper noun absent from sources (capitalized n-gram check
     against profile vocabulary).
  3. **LLM judge** (`FactCheckAgent`, gpt-4.1-mini) wired as an SDK `outputGuardrail` on
     `BulletWriterAgent`, catching semantic inflation ("led" vs "contributed"); tripwire → retry once with
     violation feedback, then revert to original bullet.
  Failing items revert to the original text and are listed in `guardrailReport` shown to the user.
- **Rationale**: Layer 1 removes most risk by construction; layer 2 is deterministic and testable for
  SC-004; layer 3 covers nuance.
- **Alternatives**: LLM-judge only — non-deterministic, can't guarantee SC-004.

## R4. Agent instructions from the resume skills

- **Decision**: Condense `.claude/skills/{resume-ats-optimizer,resume-bullet-writer,resume-section-builder,
  resume-version-manager,creative-portfolio-resume}/SKILL.md` into versioned prompt files under
  `backend/src/ai/prompts/*.md`, loaded at boot. Each prompt adds a hard "Truthfulness rules" block.
  Mapping: section-builder → `SectionBuilderAgent`; bullet-writer → `BulletWriterAgent`; ats-optimizer →
  `JdAnalyzerAgent` (keyword extraction steps) + `AtsOptimizerAgent` (report/recommendations);
  version-manager → naming conventions + version metadata rules in `ResumesService`; creative-portfolio →
  creative template design rules + its ATS warning copy.
- **Rationale**: Skills are the canonical domain guidance (constitution); prompt files are reviewable and
  diffable.

## R5. Models

- **Decision**: Per-agent env config `AI_MODEL_<AGENT>` with defaults: parser, section builder, bullet
  writer, ATS optimizer → `gpt-4.1`; JD analyzer and fact-check → `gpt-4.1-mini`. `OPENAI_API_KEY` from env.
  Temperature low (0.2) for parser/analyzer, 0.5 for writing.
- **Rationale**: Owner decision (configurable, gpt-4.1 default).

## R6. Deterministic match score (Constitution III)

- **Decision**: `MatchScoreService` (pure). Normalize terms (lowercase, strip punctuation, simple
  singularization, synonym map e.g. `js→javascript`, `k8s→kubernetes`, `postgres→postgresql`). Each JD
  keyword has `importance` (required=3, preferred=2, mentioned=1) × category factor (hard skill/tool 1.0,
  certification 1.0, responsibility 0.6, soft skill 0.4). Score = 100 × Σ weight(matched) / Σ weight(all),
  rounded. "Before" matches against the full profile text; "after" matches against the resume content.
  Output includes matched/missing lists and placement (summary/skills/experience).
- **Rationale**: Reproducible (FR-022), explainable, cheap.
- **Alternatives**: Embedding similarity — not explainable, not deterministic across model versions.

## R7. Upload parsing

- **Decision**: Sniff type with `file-type` (PDF/DOCX only, ≤ 10 MB). Extract text: `pdfjs-dist` (PDF),
  `mammoth` (DOCX). Reject if extracted text < 200 chars (image-only scan) or PDF encrypted. Then
  `ResumeParserAgent` → `ProfileDraft` (zod) with per-field `confidence`. `ProfileMergeService` matches
  drafts to existing entries by keys: experience (normalized company + title + overlapping dates),
  education (institution + degree), skill (normalized name), certification (name + issuer), project
  (name). Produces `added | duplicate | conflict` decisions for the review UI.
- **Original files**: kept (owner decision) via `StoragePort`; `LocalDiskStorageAdapter` (dev, outside web
  root, path `STORAGE_DIR`), `S3StorageAdapter` later. Keys are random UUIDs, never filenames.

## R8. Rendering & PDF (Constitution II)

- **Decision**: Handlebars HTML templates + per-template CSS, rendered server-side by `TemplateRenderer`
  (same HTML for live preview and PDF). PDF via Playwright Chromium `page.setContent()` + `page.pdf()`
  (Letter/A4 by locale; default Letter), `printBackground`, `preferCSSPageSize`. A single pooled browser
  instance per process. Metadata (Title, Author, Subject, Keywords, Creator) set with `pdf-lib` after render.
- **Fonts**: OFL fonts bundled from `@fontsource/*` woff2 (no network at render): Inter, Lato, Roboto,
  Source Sans 3, Open Sans, Merriweather, EB Garamond, Carlito (Calibri-metric compatible) → 8 fonts (≥ 6
  required). Chromium embeds subset fonts with ToUnicode maps → extractable text.
- **Templates**: ATS-safe single column: `classic`, `modern`, `compact`, `executive`, `minimal`.
  Designed: `creative` (two-column sidebar) flagged `atsSafe=false` with warning.
  ATS-safe rules: no tables/flex columns for content, no CSS `::before` content for text, no icons-as-text,
  headings are real text with standard names, contact in body, no header/footer regions.
- **Themes**: 8 accent palettes as CSS variables (`--accent`, `--accent-muted`): navy, slate, emerald, teal,
  burgundy, indigo, charcoal, ocean. Body text stays near-black for contrast/OCR; accent on headings/rules.
- **Page fitting**: `PageFitService` renders, counts pages (pdf-lib), and if over target trims in
  relevance order (lowest-relevance bullets → older roles condensed to header lines → optional sections),
  re-rendering up to 5 times; trimmed items recorded in `content.omitted` (FR-063). Also may step font size
  down by 0.5 pt within the allowed range before dropping content.
- **ATS round-trip test**: `pdfjs-dist` text extraction → assert headings, names, dates, contact, all bullets
  recovered in order, for every template × theme × font (5 × 8 × 8 = 320 PDFs; run in CI nightly; a
  representative subset on every PR).
- **Alternatives**: React-PDF (`@react-pdf/renderer`) — separate layout engine, preview ≠ PDF, weaker CSS;
  Puppeteer — equivalent, Playwright already used for e2e.

## R9. Long-running AI operations

- **Decision**: `generation_jobs` table + in-process async runner (`JobsService`); endpoints return
  `202 {jobId}`; web polls `GET /jobs/:id` (1s → 3s backoff). Jobs time out at 180 s; stuck `running` jobs
  are failed on boot.
- **Rationale**: Generation takes 20–60 s; avoids HTTP timeouts without adding Redis for MVP.
- **Alternatives**: BullMQ + Redis — revisit when running >1 backend instance.

## R10. Authentication (Constitution VI)

- **Decision**: Access token: JWT HS256, 15 min, claims `{sub, sid}`, sent as `Authorization: Bearer`;
  held in memory in the web app. Refresh token: opaque `"<sessionId>.<256-bit random>"`, 7-day sliding
  expiry, argon2id hash stored in `sessions`, delivered as `httpOnly; Secure; SameSite=Strict;
  Path=/api/v1/auth` cookie. Rotation on every refresh: a session row tracks `currentTokenHash` and
  `previousTokenHash`; presenting a previous (already rotated) token = reuse → revoke the session family.
  Refresh/logout also require header `X-Requested-With: fetch` (CSRF defense in depth).
  Passwords: argon2id; min 10 chars + common-password denylist. `@nestjs/throttler`: login 5/min/IP+email,
  register 3/min/IP; AI quota 50 jobs/user/day counted from `generation_jobs`.
- **Alternatives**: Refresh JWT (stateless) — can't revoke/detect reuse without a store anyway.

## R11. Testing

- **Decision**: Jest (unit + integration), `@testcontainers/postgresql` for integration with real migrations,
  supertest for HTTP; `FakeAgentRunner` returns fixture outputs (no live LLM in CI); fixture resumes
  (PDF/DOCX) under `backend/test/fixtures`; Playwright e2e for web (`web/e2e`). Optional `npm run eval:ai`
  runs the SC-002/SC-004 benchmark against the real API (manual, not CI).

## R12. Web app

- **Decision**: Next.js 16 App Router, TypeScript, Tailwind, TanStack Query, react-hook-form + zod.
  API client generated types from `contracts/openapi.yaml` (`openapi-typescript`). Live preview: web POSTs
  design settings to `POST /resumes/:id/preview` and renders returned HTML in a sandboxed iframe via
  `srcdoc` (no cookies/auth in iframe; `sandbox=""`). Preview debounced 300 ms (SC-006 ≤ 2 s).

## R13. Implementation deviations (recorded during Wave 1)

- **Auth library**: `@nestjs/authentication` 0.1.7 (first-party) instead of hand-rolled `@nestjs/jwt` +
  passport + argon2. It provides the global guard, `@Public()`, `@CurrentUser()`, JWT access tokens and
  rotating refresh tokens with family reuse detection. Passwords: its scrypt `PasswordHasher` (OWASP
  N=2^17). Refresh tokens persisted by `TypeOrmRefreshTokenStore`, verified with the package's
  `authenticationStoreContract()` incl. concurrent cases. Constitution amended to 1.0.1.
- **Tests**: Vitest (NestJS 12 / Next 16 scaffold default) instead of Jest. Backend: `npm test` (unit),
  `npm run test:int` (testcontainers). Web: Vitest + Testing Library; Playwright e2e.
- **Validation**: zod schemas through Nest's `StandardSchemaValidationPipe` (`@Body({ schema })`), 422 on failure.
- **Ports**: PostgreSQL container on **5434** (5432/5433 in use locally); web dev on **3100**.
- **Env files**: template committed as `backend/env.example` (owner tooling blocks `.env*`); backend loads
  `backend/.env` via `process.loadEnvFile()` when present.
- **Telemetry**: NestJS Observe removed from the scaffold (PII-heavy app; opt-in later).
