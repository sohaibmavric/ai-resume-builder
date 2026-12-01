# Contract: Profile Assistant API & Agent Tools

Base `/api/v1`, bearer auth, user-scoped (foreign ids → 404). Errors use the 001 `Error` schema.

## REST

| Method & path | Body | Response |
|---|---|---|
| `GET /assistant/conversation?jobDescriptionId=` | – | `ConversationView` (creates the conversation and, for a job, the kickoff greeting on first open) |
| `POST /assistant/messages` | `{ jobDescriptionId?: uuid, text: string(1..4000) }` | `ConversationView` (with the new user + assistant messages and any new proposals). 429 `AI_QUOTA_EXCEEDED` |
| `POST /assistant/proposals/:id/approve` | `{ text?: string }` (edited bullet text, add_bullet only) | `ConversationView`; 409 if not pending; failed proposals carry `errorCode` |
| `POST /assistant/proposals/:id/reject` | – | `ConversationView` |
| `DELETE /assistant/conversation?jobDescriptionId=` | – | 204 |

```ts
ConversationView = {
  id; jobDescriptionId: string | null;
  job: { id; title; company; matchScore: number; missing: { term; importance; category }[] } | null;
  messages: { id; role: 'user' | 'assistant'; text; createdAt }[];
  proposals: Proposal[];          // all proposals of the conversation, oldest first. origin 'gap' = app-suggested
                                  // card for a missing job keyword (created when a job conversation is opened)
}
Proposal = { id; type; payload; origin: 'gap' | 'chat'; status; errorCode: string | null; createdAt; decidedAt: string | null; sourceMessageIds: string[] }
```

## Proposal payloads

| type | payload |
|---|---|
| `add_skill` | `{ name: string(1..80), category: 'technical'|'tool'|'soft'|'language'|'domain' }` |
| `remove_skill` | `{ skillId: uuid, name: string }` |
| `add_bullet` | `{ experienceId: uuid, roleLabel: string, text: string(1..500) }` |
| `add_certification` | `{ name: string(1..200), issuer: string|null, issueDate: 'YYYY'|'YYYY-MM'|null }` |

## Agent tools (deterministic guards in code)

| tool | input | guard → result |
|---|---|---|
| `get_profile_overview` | – | roles `{id, title, company, dates}`, skills, certifications |
| `get_job_gaps` | – | job title, missing keywords (required first), declined keywords, score; `null` if general |
| `propose_add_skill` | `{ name, category }` | blocked if not mentioned in a user message, declined, or already in profile |
| `propose_remove_skill` | `{ name }` | blocked if not in profile |
| `propose_add_bullet` | `{ experienceId, text }` | blocked if role not owned, or guardrail finds a number/skill/name absent from user messages + role text |
| `propose_add_certification` | `{ name, issuer, issueDate }` | blocked if the name is not in a user message |
| `record_declined_keyword` | `{ keyword }` | stores it; later proposals for it are blocked |

Tool results: `{ ok: true, proposalId }` or `{ blocked: string }` (the model must then ask the user, not retry with
invented content).
