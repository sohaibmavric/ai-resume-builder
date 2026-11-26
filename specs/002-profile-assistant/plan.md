# Implementation Plan: Profile Assistant

**Branch**: `002-profile-assistant` | **Date**: 2026-11-26 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/002-profile-assistant/spec.md`

## Summary

A conversational assistant (floating button on every signed-in page, deep-linked from a job's missing keywords) built
as an OpenAI Agents SDK tool-using agent. The agent can read the profile and the job's gaps, and can only **propose**
changes through tools (add/remove skill, add bullet to an existing role, add certification, record a declined
keyword). Proposals are stored and shown as cards; nothing changes until the user approves, and approval is applied
by the existing validated `ProfileWriter`. Truthfulness is enforced in the tool layer, not only in the prompt.

## Technical Context

**Language/Version**: TypeScript 5.x (strict), Node.js 24
**Primary Dependencies**: existing stack (NestJS 12, TypeORM, `@openai/agents` 0.22 with `tool()` + `run()` history,
zod 4; Next.js 16, TanStack Query)
**Storage**: PostgreSQL: `assistant_conversations`, `assistant_messages`, `profile_change_proposals`
**Testing**: Vitest unit (tools, guards, fake assistant), integration (testcontainers), Playwright e2e (AI_FAKE)
**Target Platform**: same as 001
**Project Type**: web application (backend + web)
**Performance Goals**: reply < 10 s p95 (SC-005); approve/apply < 1 s
**Constraints**: proposals only (no direct writes); per-user isolation; AI quota shared with generation jobs
**Scale/Scope**: 1 general + 1 per-job conversation per user; history capped at last 40 SDK items per turn

## Constitution Check

| # | Principle | Gate | Status |
|---|---|---|---|
| I | Truthfulness | Agent cannot write; skills must be user-stated; bullets pass FabricationGuardrail vs user words + role; declined keywords blocked | ✅ |
| II | ATS-first | No rendering changes | ✅ n/a |
| III | Measurable alignment | Live match score after each applied change (existing MatchScoreService) | ✅ |
| IV | Test-first | Tool guards unit-tested; fake assistant for integration/e2e; adversarial cases | ✅ |
| V | Layered | `AssistantRunner` port (OpenAI + Fake adapters); tools call services; controller thin | ✅ |
| VI | Security & privacy | user-scoped queries, 404 for foreign ids, quota, no PII logs, export + cascade delete | ✅ |
| VII | Data integrity | Reversible migration; apply via ProfileWriter in a locked profile transaction | ✅ |

## Design decisions (research)

- **R1 Agent shape**: one tool-using `Agent` ("profile_assistant"); multi-turn by persisting `result.history`
  (`AgentInputItem[]`, last 40 items) in the conversation row and passing it back to `run()`. `maxTurns: 8`.
  *Alternative*: SDK `needsApproval` interruptions; rejected because approvals happen asynchronously in the UI, maybe
  much later, and proposals must survive reloads; a proposals table is simpler and auditable.
- **R2 Tools** (contracts/assistant.md): `get_profile_overview`, `get_job_gaps`, `propose_add_skill`,
  `propose_remove_skill`, `propose_add_bullet`, `propose_add_certification`, `record_declined_keyword`.
  Tools return short JSON results; blocked proposals return `{ blocked: reason }` so the model asks the user instead.
- **R3 Truthfulness guards (deterministic, in tools)**:
  - add skill / certification: the name must appear (synonym-aware) in a *user* message of this conversation.
  - declined keywords: stored per conversation; proposing them is blocked.
  - add bullet: target role must exist and be owned; text checked with `FabricationGuardrail.checkBullet` using the
    user's messages + the role's existing text as sources (numbers, skills, unknown names).
  - remove skill: skill must exist; never touches bullets.
- **R4 Kickoff**: opening a job conversation with no messages creates a deterministic (non-AI) greeting listing the
  job and missing keywords (required first) and asking about the first. No AI cost, always truthful.
- **R5 Quota**: each user message that triggers an AI turn counts toward `AI_DAILY_QUOTA` together with generation
  jobs (`JobsService.assertQuota(userId, extraUsedToday)`).
- **R6 Fake assistant** (`AI_FAKE=true`): deterministic rule-based agent that calls the *same* tool functions
  (yes/no answers, "add X", "remove X", "add all" refusal, role disambiguation), so integration and e2e tests exercise
  the real guards and apply path.
- **R7 Web**: `AssistantProvider` (open/close, scope) in the app layout; FAB + right-side dialog panel; proposal cards
  with Approve / Edit / Reject; job page gap notice + missing chips call `openForJob(jobId)`.

## Project Structure

```text
backend/src/assistant/
├── entities.ts                     # conversation, message, proposal
├── assistant.schemas.ts            # zod: proposal payloads, request bodies
├── assistant-tools.ts              # tool context + guards + tool implementations (SDK-agnostic)
├── assistant.prompt.ts             # instructions
├── runners/assistant-runner.ts     # port
├── runners/openai-assistant-runner.ts
├── runners/fake-assistant-runner.ts
├── proposal-applier.service.ts     # approve -> ProfileWriter
├── assistant.service.ts            # conversations, turns, kickoff, quota, match
├── assistant.controller.ts
└── assistant.module.ts (+ export contributor)
backend/src/database/migrations/1764000000008-ProfileAssistant.ts
web/src/components/assistant/{assistant-provider,assistant-fab,assistant-panel,proposal-card}.tsx
web/src/lib/api/assistant-hooks.ts
```

## Complexity Tracking

No constitution violations.
