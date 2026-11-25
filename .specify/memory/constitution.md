<!--
Sync Impact Report
- Version change: 1.0.0 → 1.0.1 (PATCH: tooling wording only)
- 1.0.1: password hashing allows scrypt (memory-hard, via @nestjs/authentication); DTO validation
  allows zod Standard Schema; testing names Vitest (NestJS 12 / Next 16 defaults)
- Prior: (template) → 1.0.0
- Modified principles: all placeholders replaced (initial ratification)
- Added principles: I. Truthfulness / No Fabrication; II. ATS-First Output;
  III. Measurable JD Alignment; IV. Spec-Driven & Test-First; V. Layered Architecture & SOLID;
  VI. Security & Privacy; VII. Data Integrity
- Added sections: Technology & Platform Constraints; Development Workflow & Quality Gates
- Removed sections: none
- Templates:
  ✅ .specify/templates/plan-template.md — "Constitution Check" gate is derived from this file at
     plan time (placeholder "[Gates determined based on constitution file]"); no edit needed
  ✅ .specify/templates/spec-template.md — no mandatory section changes
  ✅ .specify/templates/tasks-template.md — test-first ordering already supported
  ✅ .specify/templates/commands/ — directory not present (commands shipped as .claude/skills)
- Deferred TODOs: none
-->

# AI Resume Builder Platform Constitution

## Core Principles

### I. Truthfulness / No Fabrication (NON-NEGOTIABLE)

- AI tailoring MAY rephrase, reorder, emphasize, condense, and surface quantification that already
  exists in the user's profile. It MUST NOT invent employers, titles, dates, degrees,
  certifications, skills, tools, or metrics.
- Every claim in a tailored resume MUST trace to a source field in the user's master profile
  (source reference stored with the generated content).
- An output guardrail MUST validate tailored content against the profile before it is persisted
  or rendered; violations are rejected or flagged for the user, never silently shipped.
- Skills present in the job description but absent from the profile are reported as gaps; they
  are never inserted into the resume.

Rationale: a fabricated resume harms the user (offer rescission, reputational risk). Trust is the
product.

### II. ATS-First Output

- Every generated PDF MUST have a real, selectable text layer (no text rendered as images).
- ATS-mode templates MUST use a single-column reading order, standard section headings
  (Summary, Experience, Education, Skills, Certifications, Projects), embedded ATS-safe fonts,
  and MUST NOT place key data in tables, text boxes, columns, images, or page headers/footers.
- Contact information MUST live in the document body.
- Every template × theme × font combination offered as "ATS-safe" MUST pass an automated
  round-trip test: generate PDF → extract text → assert all sections, headings, dates, and
  contact fields are recovered in correct order.
- Visually rich ("designed") templates MAY exist but MUST be labelled as not ATS-optimized and
  MUST still have a real text layer.

Rationale: an ATS that cannot parse a resume rejects it before a human sees it.

### III. Measurable JD Alignment

- Job-description analysis MUST produce a structured keyword set (hard skills, soft skills,
  tools, certifications, titles, responsibilities) with importance weights.
- A match score MUST be computed deterministically (keyword coverage, weighted) and shown
  before and after tailoring; LLM analysis supplements but never replaces the deterministic score.
- Gaps MUST be reported honestly with suggestions (e.g., "add if you have it"), never auto-filled.

Rationale: users need to see and trust why a resume fits a JD.

### IV. Spec-Driven & Test-First

- Work flows spec → plan → tasks → implement via spec-kit; implementation without an approved
  spec and plan is not allowed for features.
- Services MUST have unit tests; API modules MUST have integration tests against a real
  PostgreSQL (container); core user journeys MUST have e2e tests.
- Agents MUST be tested with mocked model responses (no live LLM calls in CI); guardrails MUST
  have dedicated tests including adversarial fabrication cases.
- PDF templates MUST have snapshot tests plus the ATS round-trip test from Principle II.

Rationale: AI output is non-deterministic; contracts around it must be deterministic.

### V. Layered Architecture & SOLID

- Backend: NestJS, TypeScript `strict`, feature modules; controller → service → repository.
  Controllers contain no business logic; all input validated by schema DTOs (zod via Standard Schema, or class-validator).
- AI agents (OpenAI Agents SDK) are isolated behind an application port (`AgentService`
  interface) so model, provider, or SDK can change without touching domain services.
- Rendering (HTML templates → PDF) is isolated behind a `PdfRenderer` port.
- Prefer small focused functions and existing repo conventions over new patterns.

Rationale: AI tooling churns quickly; isolation keeps the domain stable.

### VI. Security & Privacy

- Resumes are PII. Authentication uses JWT: short-lived access tokens and rotating refresh
  tokens; refresh tokens are stored hashed (SHA-256 of a high-entropy secret) and revocable with
  reuse detection; passwords hashed with a memory-hard KDF (scrypt N≥2^17 or argon2id).
- Every query on user data MUST be scoped by the authenticated user id (no IDOR).
- Uploads MUST be validated by MIME sniffing and size (PDF/DOCX only, ≤ 10 MB) and stored
  outside the web root.
- No secrets or PII in logs, errors, analytics, or commits. Secrets come from environment config.
- Users MUST be able to export all their data (JSON) and delete their account and all data.
- Rate limiting MUST protect auth and AI endpoints.

Rationale: a breach of resume data is a breach of identity data.

### VII. Data Integrity

- PostgreSQL via TypeORM. `synchronize` is forbidden outside local throwaway dev; every schema
  change ships as a reversible migration (`up` and `down`).
- The master profile is the single source of truth. Tailored resumes are immutable, versioned
  snapshots linked to a job description and a template configuration.
- Deletions of user data cascade correctly; foreign keys and constraints are enforced in the DB.

Rationale: version history and traceability (Principle I) depend on immutable snapshots.

## Technology & Platform Constraints

- Layout: `backend/` and `web/` sibling folders (not a monorepo), plus `specs/` and
  `docker-compose.yml` at the root.
- Backend: NestJS, TypeORM, PostgreSQL, `@openai/agents` (TypeScript SDK) with `zod` structured
  outputs, Playwright (Chromium) for HTML → PDF, Vitest for tests.
- Web: Next.js (App Router), TypeScript, Tailwind CSS.
- Local development: Docker Compose for PostgreSQL; configuration via environment variables with a
  committed `.env.example` (no real values).
- Agent knowledge: the resume skills in `.claude/skills/resume-*` and
  `.claude/skills/creative-portfolio-resume` are the canonical domain guidance for agent
  instructions (ATS rules, bullet frameworks, section building, version management, creative
  design).

## Development Workflow & Quality Gates

- Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`).
- A change is done only when: tests pass, lint/typecheck pass, migrations are reversible,
  QA has verified acceptance criteria, and code review has approved the diff.
- Any plan that violates a principle MUST record the violation and justification in the plan's
  Complexity Tracking table.
- Destructive or production-affecting operations (dropping data, prod deploys, force-push)
  require explicit owner approval.

## Governance

- This constitution supersedes other practices in this repository. Plans and reviews MUST check
  compliance (plan "Constitution Check" gate, re-checked after design).
- Amendments: propose the change in a PR that updates this file, the Sync Impact Report, and any
  affected templates; owner approval required.
- Versioning: MAJOR for removing/redefining principles, MINOR for new principles or materially
  expanded guidance, PATCH for clarifications.
- Runtime development guidance lives in `CLAUDE.md` and the active feature's `plan.md`.

**Version**: 1.0.1 | **Ratified**: 2026-11-25 | **Last Amended**: 2026-11-25
