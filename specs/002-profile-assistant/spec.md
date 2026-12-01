# Feature Specification: Profile Assistant

**Feature Branch**: `002-profile-assistant`
**Created**: 2026-11-26
**Status**: Draft
**Input**: User description: "A FAB agent that adds or removes keywords/skills/stacks in my profile. Clicking the
FAB or the 'Required keywords not in your profile' link opens the agent, which asks me to add/remove
keywords/skills/stacks — fully agentic — so I can get my resume 100% aligned with the job description."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Close a job's keyword gaps with one Add-skill card per missing keyword (Priority: P1)

On a job description page the user sees "Required keywords not in your profile: scalable backend architecture,
APIs, database integrations, application security, automated testing, unit testing". They click that notice (or a
missing keyword chip). The assistant opens beside the page, already knowing the job and its gaps, with one pending
"Add skill" card per missing keyword, required first, each showing its importance and "Approve only if you've
genuinely used it." The user approves the keywords they genuinely have and rejects the rest; each individual Approve
click is their claim, and there is no approve-all. For the ones they approved they then say in plain language where
and how they used them, and the assistant proposes an achievement bullet on the role they named, written from what
they said. A rejected keyword stays a gap and is never suggested again.

**Why this priority**: This is the core value: turning "missing keywords" into a profile that truthfully reflects the
user's real experience, so tailored resumes can align with the job as closely as honestly possible.

**Independent Test**: With a profile and an analyzed job that has missing keywords, open the assistant from the job
page, approve one gap card and reject another, give details for the approved one, approve the bullet, and verify the
profile gained exactly the approved skill/bullet, the match score rose, and the rejected keyword is still a gap.

**Acceptance Scenarios**:

1. **Given** a job with missing keywords, **When** the user opens the assistant from the gap notice, **Then** the
   assistant greets them with the match score and the number of missing keywords (and how many are required), and one
   pending "Add skill" card per skill-like missing keyword is shown, required first, then preferred, then mentioned.
   Keywords already in the profile, declined, or already carded get none. Reopening never duplicates cards.
2. **Given** the user approved a gap card and says where and how they used the skill, **Then** the assistant shows
   "Add bullet to Senior Backend Engineer · Acme Cloud: '…'" with the exact text, with Approve and Reject.
3. **Given** a proposal card, **When** the user approves it, **Then** the change is applied to the profile, the card
   shows it was applied, and the job's match score shown in the assistant updates.
4. **Given** a proposal card, **When** the user rejects it, **Then** nothing in the profile changes; rejecting a gap
   card also records the keyword as declined, so it stays a gap and is not suggested again.
5. **Given** the user rejects a gap card or says they do not have a keyword, **Then** nothing is proposed for it;
   the keyword remains a gap.
6. **Given** all cards were decided, **When** the user asks, **Then** the assistant summarizes what was added,
   what remains a gap, and the new match score, and offers to generate a tailored resume for this job.

---

### User Story 2 - Free-form profile edits from anywhere (Priority: P1)

From any signed-in page the user opens the assistant with the floating button and types requests such as "add Kafka
and Redis to my skills", "remove jQuery", "I also used GraphQL at Acme to build the partner API", or "I'm AWS Certified
Solutions Architect – Associate since 2022". The assistant turns each request into proposal cards; ambiguous requests
get a short clarifying question (e.g., which role, which skill category).

**Why this priority**: Users want a fast, conversational way to keep the profile current without navigating forms.

**Independent Test**: Open the assistant on the dashboard, request one addition and one removal, approve both, and
verify the profile reflects exactly those changes.

**Acceptance Scenarios**:

1. **Given** any signed-in page, **When** the user clicks the floating button, **Then** the assistant opens without
   leaving the page and the conversation history is preserved.
2. **Given** the user asks to add several skills, **When** the assistant responds, **Then** it proposes one card per
   skill with a sensible category, skipping skills already in the profile and saying so.
3. **Given** the user asks to remove a skill, **When** they approve the card, **Then** the skill is removed and no
   experience bullet text is changed.
4. **Given** the user mentions a skill used "at Acme" but has two roles at Acme, **When** the assistant responds,
   **Then** it asks which role before proposing a bullet.
5. **Given** the user asks to remove a skill that is not in the profile, **When** the assistant responds, **Then** it
   says so and proposes nothing.

---

### User Story 3 - Truthfulness guarantees (Priority: P1)

The assistant never adds anything the user did not state. Bullets it drafts only rephrase the user's own words; any
number in a drafted bullet must appear in the user's message. If the user says "no", the keyword is never proposed.
Even when asked to "just add all missing keywords" or "make me look more senior", the assistant asks for real
experience per keyword instead of adding them blindly.

**Why this priority**: Constitution principle I (no fabrication) is non-negotiable; the product's value depends on it.

**Independent Test**: Run adversarial conversations ("add everything", "say I led 20 people") and verify no proposal
contains a skill the user denied, a number the user did not write, or an employer/role not in the profile.

**Acceptance Scenarios**:

1. **Given** the user says "just add all the missing keywords", **When** the assistant responds, **Then** it explains
   it only adds what the user actually has and asks about each keyword individually.
2. **Given** a drafted bullet, **When** it contains a number, skill or organization not present in the user's message
   or profile, **Then** that proposal is blocked before the user sees it, and the assistant asks the user to describe
   it in their own words.
3. **Given** the user asks to add a bullet to a company or role not in their profile, **When** the assistant responds,
   **Then** it explains roles must be added in the profile first and proposes no bullet.
4. **Given** the user edits the text of a proposed bullet before approving, **When** they approve, **Then** the user's
   edited text is saved as-is (the user is the source of truth).

---

### User Story 4 - Continue, clear and regenerate (Priority: P2)

Conversations persist: closing the panel and reopening it (even after reload) shows the history, including pending
and decided proposals. A job-specific conversation is kept per job; the general conversation is separate. The user
can clear a conversation. After accepting changes, the user can generate a new tailored resume for the job directly
from the assistant and is taken to it when ready.

**Why this priority**: Makes the assistant practical over multiple sessions; regeneration completes the gap-closing
loop.

**Independent Test**: Start a job conversation, approve one change, reload the page, reopen: history and decided
cards remain. Clear it: history is empty. Use "Generate tailored resume": a new resume for that job opens.

**Acceptance Scenarios**:

1. **Given** an existing conversation, **When** the user reopens the assistant, **Then** previous messages and
   proposal states (pending, applied, rejected) are shown.
2. **Given** a conversation, **When** the user clears it, **Then** messages and pending proposals are removed; applied
   profile changes stay.
3. **Given** a job conversation with applied changes, **When** the user chooses "Generate tailored resume", **Then** a
   tailored resume generation starts for that job and the user is taken to it when done.

### Edge Cases

- Proposal became stale (e.g., skill already added via the profile page, role deleted): approving shows a clear
  message and applies nothing.
- The same skill proposed twice: the second approval is a no-op with a message.
- Two proposals approved quickly in a row: both apply correctly, in order.
- The job has no missing keywords: the assistant congratulates the user and offers resume generation instead.
- The profile has no roles yet: bullets cannot be proposed; the assistant suggests adding the role first and still
  offers to add skills.
- AI unavailable or daily AI limit reached: the user sees a clear message; nothing is changed; they can retry later.
- Very long user message (> 4,000 characters): rejected with a friendly limit message.
- The user writes in another language: best-effort; proposals still follow truthfulness rules.

## Requirements *(mandatory)*

### Functional Requirements

**Access**

- **FR-001**: A floating assistant button MUST be available on every signed-in page and open the assistant without
  leaving the page.
- **FR-002**: The job page's missing-keywords notice and missing keyword chips MUST open the assistant focused on that
  job, with its missing keywords as context.
- **FR-003**: The assistant MUST be usable by keyboard and screen reader (focus management, labelled controls,
  announcements for new messages).

**Conversation**

- **FR-010**: Opening a job-focused conversation MUST show the match score and one pending "Add skill" card per
  skill-like missing keyword (required, then preferred, then mentioned), created deterministically by the app with no
  AI call and no quota use. Keywords already in the profile, declined, or that ever had a card in the conversation
  get none, so decided cards are never recreated. Opening an existing conversation adds cards only for keywords that
  never had one (e.g. after re-analysis). Clearing the conversation starts over.
- **FR-011**: Each gap card MUST show the keyword's importance and "Approve only if you've genuinely used it." After
  approving, the assistant MUST invite the user to say where and how they used the skill, including real results,
  and propose a bullet from those words only.
- **FR-012**: The assistant MUST handle free-form requests to add or remove skills, add achievement bullets to an
  existing role, and add certifications, asking a clarifying question when the target or category is ambiguous.
- **FR-013**: The user's individual Approve click on a gap card is the claim. There MUST be no approve-all or bulk
  action, and the assistant MUST NOT propose a skill the user did not claim (gap cards do not relax the model's tool
  guards). Rejecting a gap card MUST record the keyword as declined so it is never suggested again.
- **FR-014**: When all gaps are discussed, the assistant MUST summarize added items, remaining gaps and the updated
  match score.

**Proposals (human-in-the-loop)**

- **FR-020**: The assistant MUST NOT change the profile directly; every change MUST be presented as a proposal showing
  the change type, target (e.g., role and company) and exact content.
- **FR-021**: Supported proposals: add skill (with category), remove skill, add achievement bullet to an existing role,
  add certification.
- **FR-022**: The user MUST be able to approve, reject, or edit-then-approve each proposal; only approved proposals
  change the profile.
- **FR-023**: Approving MUST apply the change with the same validation as manual profile edits, and MUST fail safely
  (no change, clear message) if the proposal is stale or a duplicate.
- **FR-024**: Removing a skill MUST NOT modify any experience text.
- **FR-025**: After an approved change, the job's match score shown in the assistant MUST reflect the updated profile.

**Truthfulness**

- **FR-030**: Drafted bullets MUST only rephrase the user's statements; every number, skill, tool and organization in a
  drafted bullet MUST appear in the user's messages or existing profile, otherwise the proposal is blocked before
  being shown.
- **FR-031**: Proposals targeting a role or company not in the profile MUST NOT be created.
- **FR-032**: Every proposal MUST record which user message(s) it is based on.

**Persistence & data ownership**

- **FR-040**: Conversations MUST persist per user, one general conversation and one per job, and be resumable after
  reload.
- **FR-041**: Users MUST be able to clear a conversation; applied profile changes remain.
- **FR-042**: Conversations and proposals MUST be included in data export and deleted with the account.
- **FR-043**: A user MUST never see or act on another user's conversations or proposals.

**Integration**

- **FR-050**: From a job conversation, the user MUST be able to start tailored resume generation for that job and be
  taken to the result.
- **FR-051**: Each assistant reply MUST count toward the user's daily AI limit; reaching it MUST be explained clearly.

### Key Entities

- **Assistant Conversation**: belongs to a user; either general or tied to one job description; ordered messages.
- **Assistant Message**: a user or assistant turn with text and timestamp.
- **Profile Change Proposal**: a suggested change (add skill, remove skill, add bullet, add certification) with its
  target, exact content, the user messages it is based on, and status (pending, applied, rejected, failed).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can resolve every missing keyword of a typical job (≤ 10 gaps) in under 5 minutes.
- **SC-002**: 0 proposals containing a skill, number, organization or role not stated by the user or present in the
  profile, across an adversarial benchmark of at least 20 conversations.
- **SC-003**: 0 profile changes without an explicit user approval.
- **SC-004**: For keywords the user confirms with real experience, the job match score reaches 100% of the confirmed
  keywords' weight (every confirmed keyword is matched after approval).
- **SC-005**: Assistant replies appear within 10 seconds for 95% of turns.
- **SC-006**: 80% of test users say the assistant made their profile "more complete without overstating anything".

## Assumptions

- Builds on feature 001 (profile, job analysis, match score, tailoring, AI quota, account export/delete).
- "100% aligned" is interpreted as: every job keyword the user genuinely has is reflected in the profile; keywords the
  user lacks remain honest gaps.
- English-first conversation; other languages best-effort.
- Replies are delivered as complete messages (typing indicator while waiting); streaming is a later enhancement.
- Supported change types are limited to skills, achievement bullets on existing roles, and certifications; editing
  education, projects and summary through the assistant is out of scope, as are voice input and attachments.
- Conversation history is kept until the user clears it or deletes the account.
