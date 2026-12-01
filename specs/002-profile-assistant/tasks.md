---
description: "Task list for 002 Profile Assistant"
---

# Tasks: Profile Assistant

**Input**: `specs/002-profile-assistant/` (spec, plan, data-model, contracts/assistant.md)
**Tests**: required (Constitution IV). AI is faked (`AI_FAKE=true`) in all automated tests.

## Phase 1: Foundation

- [X] A001 Migration `ProfileAssistant` (conversations, messages, proposals; partial unique indexes) + entities in `backend/src/assistant/entities.ts`, registered in `backend/src/database/data-source.ts`
- [X] A002 Zod schemas for proposal payloads and request bodies in `backend/src/assistant/assistant.schemas.ts`
- [X] A003 Public `JobsService.assertQuota(userId)` + `registerUsageSource()` so assistant messages share the daily quota in `backend/src/jobs/jobs.service.ts`

## Phase 2: User Story 3 — Truthfulness guards (P1, tested first)

- [X] A004 [US3] Failing unit tests for tool guards (user-stated skills, declined keywords, owned roles, bullet guardrail vs user words, duplicates, remove-only-existing) in `backend/src/assistant/assistant-tools.spec.ts`
- [X] A005 [US3] Tool context + guards + tool implementations (SDK-agnostic) in `backend/src/assistant/assistant-tools.ts`

## Phase 3: User Stories 1 & 2 — Conversation, proposals, approval (P1)

- [X] A006 [US1] `AssistantRunner` port, `OpenAiAssistantRunner` (Agent + `tool()` wrappers, history replay, maxTurns 8, tracing off) and deterministic `FakeAssistantRunner` in `backend/src/assistant/runners/`
- [X] A007 [US1] Assistant instructions in `backend/src/assistant/assistant.prompt.ts` (one keyword at a time, ask where/how, never invent, ask on ambiguity)
- [X] A008 [US1] `ProposalApplier` (approve → ProfileWriter in locked profile transaction; stale/duplicate → failed) in `backend/src/assistant/proposal-applier.service.ts`
- [X] A009 [US1] `AssistantService` (get-or-create conversation, kickoff greeting, send message with quota, history cap, approve/reject, clear, live match) in `backend/src/assistant/assistant.service.ts`
- [X] A010 [US1] Controller + module + account export contributor in `backend/src/assistant/`
- [X] A011 [US1] Integration tests: kickoff, yes/no flow, free-form add/remove, approve/edit/reject, stale proposal, match score rises, adversarial "add all", quota 429, isolation, export/delete in `backend/test/integration/assistant.int-spec.ts`

## Phase 4: Web (US1, US2, US4)

- [X] A012 [US2] API hooks in `web/src/lib/api/assistant-hooks.ts`
- [X] A013 [US2] `AssistantProvider` + FAB + accessible panel (messages, typing state, proposal cards with Approve / Edit / Reject, clear, job header with live score, generate resume) in `web/src/components/assistant/`
- [X] A014 [US1] Job page: gap notice + missing keyword chips open the assistant for that job in `web/src/app/(app)/jobs/[id]/page.tsx`
- [X] A015 [US4] E2E: open from gaps, say yes with details → approve skill + bullet → score rises; say no → stays a gap; free-form remove; reload keeps history; clear in `web/e2e/assistant.spec.ts`

## Phase 5: Verification

- [X] A016 Full suites green (unit, integration, ATS, web, e2e), lint/typecheck, migration up/down/up
- [X] A017 Code review of the 002 diff and fixes (superseded by A022)

## Phase 6: Follow-ups (user feedback, 2026-11-27)

- [X] A018 Tailored resumes include ALL profile data (every experience, education, certification, project, skill). AI only rewrites bullets and orders/groups; nothing is dropped or condensed. Page target is soft: tighten layout first, then grow pages. `backend/src/ai/tailoring/*`, `backend/src/ai/agents/tailoring.fakes.ts`, `backend/src/ai/schemas/tailoring.schemas.ts`
- [X] A019 Reliable proposal cards: when the latest user message explicitly asks to add/remove a named skill and the runner created no matching proposal, the service creates it deterministically through the same guards. `backend/src/assistant/*`
- [X] A020 Panel hint "Profile changed: regenerate" when approved proposals are newer than the job's latest resume (existing resumes stay as snapshots). `web/src/components/assistant/*`
- [X] A021 QA: full suites + e2e covering A018–A020
- [X] A022 Code review of the full 002 diff (supersedes A017)
- [X] A023 Gap cards: opening a job conversation creates one pending Add-skill card (origin `gap`) per missing keyword, required first; no bulk approve; reject = declined; parser/guard/race/migration review fixes. `backend/src/assistant/*`, migration 009, `web/src/components/assistant/*`

- [X] A024 Resume detail page UI cleanup (header, tabbed workspace + sticky preview, compact ATS panel, tidy Design tab), responsive + accessible. `web/src/app/(app)/resumes/[id]/`, `web/src/components/resume/*`
- [X] A025 Apply ATS recommendations: classify rewrite vs needs_input; Apply = guarded section regenerate with instruction → new revision (undo via history); needs_input → open Profile assistant. Investigate "item(s) could not be extracted" check.
- [X] A026 E2E for A023–A025 + full suite on clean servers
- [X] A027 Final code review of the full diff, then commit

## Dependencies

A001–A003 → A004–A005 → A006–A011 → A012–A015 → A016–A017 → A018–A020 → A021 → A022, A023.
