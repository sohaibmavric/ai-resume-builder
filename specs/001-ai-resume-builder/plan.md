# Implementation Plan: AI Resume Builder

**Branch**: `001-ai-resume-builder` | **Date**: 2026-11-25 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/001-ai-resume-builder/spec.md`

## Summary

A web app where a user keeps one master career profile (populated by AI-parsed resume upload or manual
forms) and generates job-description-tailored resumes exported as ATS-safe PDFs in multiple templates,
themes, and fonts. Backend: NestJS + TypeORM/PostgreSQL with JWT (access + rotating refresh) auth. AI:
OpenAI Agents SDK specialist agents (parser, JD analyzer, section builder, bullet writer, ATS optimizer,
fact-check guardrail) orchestrated by deterministic code, with instructions distilled from the installed
resume skills. Truthfulness is enforced structurally (LLM never emits structured facts) plus a deterministic
fabrication guardrail. Rendering: Handlebars HTML → Playwright Chromium PDF, verified by an automated
text-extraction round-trip test. Web: Next.js App Router.

## Technical Context

**Language/Version**: TypeScript 5.x (strict), Node.js 24 LTS
**Primary Dependencies**: Backend — NestJS 12, TypeORM 1.1, `pg`, `@nestjs/jwt`, `passport-jwt`, `argon2`,
`@nestjs/throttler`, `class-validator`, `@nestjs/swagger`, `@openai/agents` 0.22 + `zod` 4, `pdfjs-dist`,
`mammoth`, `file-type`, `handlebars`, `playwright` (Chromium), `pdf-lib`, `@fontsource/*`.
Web — Next.js 16 (App Router), React 19, Tailwind CSS, TanStack Query, react-hook-form, zod,
`openapi-typescript`.
**Storage**: PostgreSQL 16 (Docker Compose locally, port 5434); private file storage via `StoragePort`
(local disk adapter in dev; S3 adapter later)
**Testing**: Vitest + supertest + `@testcontainers/postgresql` (backend); Vitest/RTL + Playwright e2e (web);
`FakeAgentRunner` for all AI in CI; ATS round-trip suite
**Target Platform**: Linux containers (backend), browser (web; evergreen desktop + mobile-responsive)
**Project Type**: Web application (backend API + web frontend, sibling folders)
**Performance Goals**: tailored generation p95 < 60 s; preview update < 2 s; CRUD API p95 < 300 ms
**Constraints**: no fabrication (0 violations on benchmark); 100% text-extractable ATS PDFs; uploads ≤ 10 MB;
50 AI jobs/user/day; no PII in logs
**Scale/Scope**: MVP target 1–5k users, single backend instance; ~25 screens; 6 user stories

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| # | Principle | Gate | Pre-design | Post-design |
|---|---|---|---|---|
| I | Truthfulness | Structured facts copied by code; guardrail before persist; gaps never inserted | ✅ | ✅ R3, agents.md (SectionPlan uses ids; FabricationGuardrail rules; FactCheckAgent) |
| II | ATS-First | Text layer, single column, standard headings, embedded fonts, round-trip test per combo | ✅ | ✅ R8, `test:ats` (5 templates × 8 themes × 8 fonts) |
| III | Measurable alignment | Deterministic score before/after; honest gaps | ✅ | ✅ R6 MatchScoreService, KeywordReport in contracts |
| IV | Spec-driven & test-first | spec → plan → tasks; tests before impl; fake LLM in CI | ✅ | ✅ R11, quickstart tests |
| V | Layered & SOLID | controller→service→repository; AgentService/AgentRunner, PdfRenderer, StoragePort ports | ✅ | ✅ structure below |
| VI | Security & privacy | JWT + rotating hashed refresh, argon2, per-user scoping, upload sniffing, rate limits, export/delete | ✅ | ✅ R10, data-model, openapi (404 for foreign ids) |
| VII | Data integrity | Reversible migrations, no synchronize, immutable revisions, FK cascades | ✅ | ✅ data-model (resume_revisions insert-only, CHECKs) |

No violations. Complexity Tracking not required.

## Project Structure

### Documentation (this feature)

```text
specs/001-ai-resume-builder/
├── plan.md              # This file
├── research.md          # Phase 0 decisions R1–R12
├── data-model.md        # Tables, constraints, value objects
├── quickstart.md        # Setup + manual validation
├── contracts/
│   ├── openapi.yaml     # REST API contract
│   └── agents.md        # Agent I/O schemas, ResumeContent, guardrail rules
└── tasks.md             # Phase 2 output (/speckit.tasks)
```

### Source Code (repository root)

```text
docker-compose.yml                  # postgres:16
backend/
├── src/
│   ├── main.ts / app.module.ts
│   ├── config/                     # typed env config (zod-validated), no secrets in code
│   ├── database/
│   │   ├── data-source.ts          # TypeORM DataSource (CLI + app)
│   │   └── migrations/             # reversible migrations
│   ├── common/                     # filters (Error schema), guards, interceptors, pipes, decorators (@CurrentUser)
│   ├── auth/                       # controller, service, jwt.strategy, sessions repository, token service, dto
│   ├── users/                      # user entity/repository, me controller (export/delete)
│   ├── profile/                    # entities per section, repositories, services, controllers, dto, completeness
│   ├── uploads/                    # controller, service, text-extractor (pdf/docx), merge service
│   ├── storage/                    # StoragePort + LocalDiskStorageAdapter
│   ├── jobs/                       # generation_jobs entity, JobsService (in-process runner), quota
│   ├── job-descriptions/           # controller, service, repository
│   ├── matching/                   # MatchScoreService, normalizer, synonyms.json, FormatChecks
│   ├── ai/
│   │   ├── ports/                  # AgentRunner port (+ OpenAiAgentRunner, FakeAgentRunner)
│   │   ├── agents/                 # parser, jd-analyzer, section-builder, bullet-writer, ats-optimizer, fact-check
│   │   ├── prompts/                # *.md distilled from .claude/skills/resume-*
│   │   ├── schemas/                # zod: ProfileDraft, JdAnalysis, SectionPlan, BulletRewrite, ResumeContent
│   │   ├── guardrails/             # FabricationGuardrail (deterministic)
│   │   └── tailoring/              # TailoringPipelineService, ContentAssembler, PageFitService
│   ├── resumes/                    # tailored resumes + revisions: controller, services, repositories, compare
│   └── rendering/
│       ├── catalog.ts              # templates, themes, fonts
│       ├── templates/<id>/         # template.hbs + style.css (classic, modern, compact, executive, minimal, creative)
│       ├── template-renderer.ts    # ResumeContent + DesignSettings → HTML
│       └── pdf/                    # PdfRenderer port, PlaywrightPdfRenderer (browser pool), metadata (pdf-lib), filename
└── test/
    ├── fixtures/                   # resumes (pdf/docx/scanned), jds, agent outputs
    ├── unit/ (co-located *.spec.ts also allowed)
    ├── integration/                # *.int-spec.ts with testcontainers
    └── ats/                        # round-trip suite
web/
├── src/
│   ├── app/
│   │   ├── (auth)/login, register
│   │   └── (app)/dashboard, profile, profile/import/[uploadId], jobs, jobs/[id], resumes, resumes/[id], resumes/compare, settings
│   ├── components/                 # ui primitives, profile forms, review diff, preview iframe, design panel
│   ├── lib/api/                    # fetch client (bearer + silent refresh), generated types, query hooks
│   └── lib/auth/                   # in-memory access token, auth context
└── e2e/                            # Playwright
```

**Structure Decision**: Web application with sibling `backend/` and `web/` (owner standard; not a monorepo).
Backend feature modules map 1:1 to spec areas; AI, rendering, storage, and matching are isolated modules
behind ports.

## Tailoring pipeline (reference flow)

```text
POST /resumes → job(tailor_resume) →
 1. load profile (version) + JD analysis (must be done)
 2. scoreBefore = MatchScore(analysis, profileText)
 3. SectionBuilderAgent(ProfileDigest, analysis, targetPages) → SectionPlan  (ids validated)
 4. BulletWriterAgent × selected entries (parallel, max 4 concurrent; FactCheck output guardrail)
 5. ContentAssembler: copy structured facts from profile by id + AI text → ResumeContent
 6. FabricationGuardrail(content, profile) → revert violating items, record report
 7. PageFitService: render → count pages → tighten layout only (font/margins/line height); never removes content; target is soft (pageCount > targetPages is reported via the page_length check)
 8. scoreAfter = MatchScore(analysis, contentText); FormatChecks(pdfText); AtsOptimizerAgent → recommendations
 9. insert tailored_resume + revision #1 (immutable); job succeeded {resumeId}
```

## Delivery phases (for tasks.md)

- **MVP (this session)**: Setup & foundation → US6 Auth → US1 Profile + upload → US2 Tailor + PDF with the
  5 ATS templates, ≥ 8 themes, ≥ 6 fonts (design picker minimal; full design panel in US4).
- **Next**: US3 review/edit, US4 full design panel + creative template + live preview, US5 versions/compare.

## Complexity Tracking

No constitution violations.
