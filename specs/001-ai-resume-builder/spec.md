# Feature Specification: AI Resume Builder

**Feature Branch**: `001-ai-resume-builder`
**Created**: 2026-11-25
**Status**: Draft
**Input**: User description: "AI Resume Builder: a web app where an authenticated user maintains one complete
master career profile and generates job-description-tailored, ATS-friendly PDF resumes — account & auth,
master profile (upload or manual), job description analysis, AI tailoring without fabrication, inline
editing, templates/themes/fonts, PDF export, and version management."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Build my master profile from an existing resume (Priority: P1)

A job seeker creates an account, uploads their current resume (PDF or DOCX), and within moments sees their
career data extracted into structured sections (contact, summary, experience, education, skills, etc.). They
review the extracted draft, correct anything wrong, and save it as their master profile. They can also add or
edit any section manually through forms.

**Why this priority**: Every other capability depends on a complete, accurate profile. Upload removes the
biggest onboarding friction (retyping a career history).

**Independent Test**: Register, upload a sample resume, review the draft, save, and confirm every section of
the profile matches the source resume and is editable. Delivers value alone as a structured career vault.

**Acceptance Scenarios**:

1. **Given** a newly registered user, **When** they upload a text-based PDF or DOCX resume, **Then** they see a
   review screen with extracted contact info, experience (company, title, dates, bullets), education, skills,
   and other detected sections, with low-confidence fields highlighted.
2. **Given** a parsed draft, **When** the user edits fields and confirms, **Then** the data is saved to the
   master profile and the draft is discarded.
3. **Given** an existing profile, **When** the user uploads another resume, **Then** matching entries (same
   company + title + overlapping dates, same institution + degree, same skill name) are merged rather than
   duplicated, and new entries are shown as additions for the user to accept or reject.
4. **Given** a user without a resume file, **When** they fill in profile forms manually, **Then** all sections
   (including custom sections) can be created, reordered, edited, and deleted.
5. **Given** an unsupported file (wrong type, over the size limit, password-protected, or image-only scan),
   **When** it is uploaded, **Then** the user sees a clear reason and nothing is saved.

---

### User Story 2 - Generate a JD-tailored, ATS-friendly resume PDF (Priority: P1)

The user pastes a job description. The system analyzes it, shows which of the job's keywords their profile
already covers (match score) and which are missing (gaps). The user chooses a target length (1 or 2 pages) and
generates a tailored resume: the most relevant experience is selected, bullets are rewritten to emphasize
matching skills and achievements, the summary and section order are adapted to the role — using only facts
from the profile. The user sees the before/after match score and an ATS compatibility report, then downloads
a PDF.

**Why this priority**: This is the core value proposition — a resume that passes ATS screening and fits the
job, produced in minutes.

**Independent Test**: With a seeded profile, paste a JD, generate, and download. Verify the PDF text is fully
extractable, the match score improved, and every statement in the resume traces to profile data.

**Acceptance Scenarios**:

1. **Given** a saved profile, **When** the user pastes a job description (with optional company, title,
   URL), **Then** they see extracted keywords grouped by category (hard skills, tools, soft skills,
   certifications, responsibilities, seniority) with importance, an initial match score (0–100), and a gap
   list.
2. **Given** an analyzed JD, **When** the user generates a tailored resume, **Then** the result contains only
   employers, titles, dates, degrees, certifications, skills, and metrics present in the profile, and each
   rewritten bullet links to its source entry.
3. **Given** a JD skill the profile lacks, **When** the resume is generated, **Then** that skill does not appear
   in the resume and is listed as a gap with the option to add it to the profile if the user truly has it.
4. **Given** a generated resume, **When** the user views results, **Then** they see the before and after match
   score and an ATS compatibility report (format checks, heading checks, keyword coverage, recommendations).
5. **Given** a tailored resume in an ATS-safe template, **When** the user downloads the PDF, **Then** all text is
   selectable and extractable in the correct reading order, the file includes document title/author/keywords
   metadata, and it is named `Firstname_Lastname_Company_Role.pdf`.
6. **Given** a target length of 1 page, **When** the resume is generated, **Then** the exported PDF fits on one
   page when layout tightening (font, margins, spacing) allows; otherwise it runs to more pages and the user is told the
   target was exceeded. No profile content is ever dropped to fit.

---

### User Story 3 - Review and refine AI changes (Priority: P2)

Before exporting, the user reviews the tailored resume side by side with the original content. For each
changed bullet they can accept, reject (revert to original), or edit inline. They can regenerate a single
section, and lock content so it is not changed by later regenerations.

**Why this priority**: Users must stay in control of what goes out under their name; trust drives adoption.

**Independent Test**: Generate a resume, reject one bullet, edit another, lock a section, regenerate, and
confirm rejected/edited/locked content is preserved and the match score updates.

**Acceptance Scenarios**:

1. **Given** a tailored resume, **When** the user views a changed bullet, **Then** they see the original and
   rewritten versions and can accept, reject, or edit it.
2. **Given** a locked bullet or section, **When** the user regenerates the resume or a section, **Then** locked
   content is unchanged.
3. **Given** an inline edit, **When** the user saves, **Then** the match score and ATS report are recalculated.
4. **Given** an inline edit that introduces a new claim not in the profile, **When** saved, **Then** the user is
   warned it is not backed by their profile (user edits are allowed; AI never adds such claims).
5. **Given** a `rewrite` recommendation, **When** the user clicks Apply, **Then** a new revision is created from
   the existing profile facts only, scores and ATS checks update, the recommendation shows "Applied" with Undo, and
   Undo restores the previous content as a new revision.
6. **Given** a recommendation whose application would require a number, metric or skill not in the profile (or a
   `needs_input` recommendation), **When** the user acts on it, **Then** no such claim appears in the resume; the
   user is told it could not be applied without inventing facts, or is sent to the Profile assistant instead.

---

### User Story 4 - Customize design: templates, themes, fonts, layout (Priority: P2)

The user picks a template, color theme, and font, adjusts font size, margins, and section order, and sees a
live preview. ATS-safe templates are clearly marked; the designed/creative template is clearly labelled as
less ATS-friendly.

**Why this priority**: Personalization is a key differentiator, but a default design already delivers value.

**Independent Test**: For one resume, switch across every template, theme, and font and confirm the preview
and exported PDF reflect each choice while content is unchanged.

**Acceptance Scenarios**:

1. **Given** a resume, **When** the user browses designs, **Then** at least 5 ATS-safe single-column templates
   (Classic, Modern, Compact, Executive, Minimal), at least 1 designed/creative template, at least 8 color
   themes, and at least 6 ATS-safe fonts are available.
2. **Given** a design change, **When** applied, **Then** the preview updates within 2 seconds and the exported
   PDF matches the preview.
3. **Given** the creative template, **When** selected, **Then** a visible notice explains it may parse less
   reliably in ATS and recommends an ATS-safe template for online applications.
4. **Given** custom font size, margins, or section order, **When** saved, **Then** they persist with that resume
   version and apply on re-download.

---

### User Story 5 - Manage resume versions and applications (Priority: P3)

Each tailored resume is saved as a version linked to its job description and design settings. The user can
list, search, rename, duplicate, compare two versions, re-download any version, and track application status
(draft, applied, interviewing, offer, rejected).

**Why this priority**: Valuable for active job seekers with many applications; not required for a first
successful resume.

**Independent Test**: Create three versions for different JDs, search by company, compare two, update a status,
and re-download an older version identical to its original export.

**Acceptance Scenarios**:

1. **Given** several versions, **When** the user searches by company, role, or name, **Then** matching versions
   are listed with JD, template, match score, status, and last updated date.
2. **Given** two versions, **When** compared, **Then** differences in content and match score are highlighted.
3. **Given** a version, **When** duplicated, **Then** an independent copy is created that can be edited without
   changing the original.
4. **Given** an older version, **When** re-downloaded after the master profile changed, **Then** the PDF reflects
   the version as saved, not the current profile.

---

### User Story 6 - Account security and data ownership (Priority: P1)

The user registers with email and password, logs in, stays signed in across sessions safely, logs out, changes
their password, exports all their data, and can permanently delete their account and all data.

**Why this priority**: Resumes contain personal data; secure access and data ownership are prerequisites.

**Independent Test**: Register, log in, log out, change password (old sessions invalidated), export data
(complete JSON), delete account, and confirm login fails and data is gone.

**Acceptance Scenarios**:

1. **Given** a visitor, **When** they register with a valid email and a password meeting policy, **Then** an
   account is created and they are signed in.
2. **Given** a signed-in user, **When** their short-lived session credential expires, **Then** it is renewed
   silently while they remain active, and they are signed out after the long-lived session expires or on logout.
3. **Given** a password change, **When** completed, **Then** all other sessions are signed out.
4. **Given** a user, **When** they request a data export, **Then** they receive a machine-readable file with
   profile, uploads metadata, job descriptions, and all resume versions.
5. **Given** a user confirming account deletion, **When** completed, **Then** all their data and files are
   permanently removed and the account cannot sign in.
6. **Given** a user, **When** they attempt to access another user's profile, JD, or resume, **Then** access is
   denied without revealing whether the resource exists.

### Edge Cases

- Scanned/image-only PDF upload: rejected with guidance to upload a text-based file or enter data manually.
- Resume in a non-English language: parsed best-effort; tailoring and ATS analysis are guaranteed for English only.
- Very long career (20+ roles): generation selects the most relevant roles to meet the target length; older
  roles can be condensed to title/company/dates.
- JD that is too short (< 50 words) or not a job description: user is warned and analysis may be limited.
- Profile with no experience entries (student/graduate): section order favors education, projects, skills.
- Employment gaps and overlapping dates: preserved as-is; never altered to hide gaps.
- AI service unavailable or times out: the user sees a retry option; no partial resume is saved as complete.
- Generated content fails the no-fabrication check: the offending item is removed or replaced with the
  original text, and the user is informed.
- Special characters, accents, and non-Latin names: rendered correctly and extractable in the PDF.
- Duplicate JD pasted twice: user is offered the existing analysis.
- Concurrent edits to the same resume in two tabs: last save wins with a warning when the version changed.

## Requirements *(mandatory)*

### Functional Requirements

**Account & Security**

- **FR-001**: System MUST allow registration with email and password (min 10 characters, not a common
  password) and reject duplicate emails.
- **FR-002**: System MUST support login, logout, silent session renewal, and logout from all sessions.
- **FR-003**: System MUST let users change their password and invalidate all other sessions on change.
- **FR-004**: System MUST restrict every profile, upload, JD, and resume to its owner.
- **FR-005**: System MUST throttle repeated failed logins and limit AI operations per user per day
  (default 50 analyses/generations per day).
- **FR-006**: Users MUST be able to export all their data in a machine-readable format.
- **FR-007**: Users MUST be able to permanently delete their account and all associated data and files.

**Master Profile**

- **FR-010**: System MUST store one master profile per user with: contact info and links, headline, multiple
  summary variants, work experience (company, title, location, start/end dates, current flag, bullets with
  optional metrics), education, categorized skills with optional proficiency, certifications, projects,
  awards, publications, volunteer work, and user-defined custom sections.
- **FR-011**: Users MUST be able to create, edit, reorder, and delete entries in every section.
- **FR-012**: System MUST accept resume uploads in PDF and DOCX up to 10 MB and reject other types.
- **FR-013**: System MUST extract structured profile data from uploads into a reviewable draft, flagging
  low-confidence fields; nothing is written to the profile until the user confirms.
- **FR-014**: System MUST merge re-uploaded data with the existing profile, detecting duplicates and presenting
  additions/conflicts for user decision.
- **FR-015**: System MUST retain the original uploaded file in private storage so the user can re-download or
  re-parse it; users can delete individual uploads, and all files are removed on account deletion.

**Job Descriptions**

- **FR-020**: Users MUST be able to save a job description as text with optional company, title, and URL.
- **FR-021**: System MUST extract weighted keywords categorized as hard skills, tools/technologies, soft
  skills, certifications, responsibilities, and seniority level.
- **FR-022**: System MUST compute a deterministic match score (0–100) of profile vs JD, reproducible for the
  same inputs, and list matched and missing keywords.

**Tailored Generation**

- **FR-030**: System MUST generate a tailored resume from the master profile for a selected JD, target length
  (1 or 2 pages), and design settings.
- **FR-031**: System MUST select relevant content, adapt section order and summary to role and career stage,
  and rewrite bullets using achievement-focused frameworks (action + result + measure) with strong action verbs.
- **FR-032**: System MUST NOT introduce employers, titles, dates, degrees, certifications, skills, tools, or
  metrics absent from the profile; every generated item MUST reference its source profile entry.
- **FR-033**: System MUST validate generated content against the profile before saving and remove or revert
  any unsupported claim, informing the user.
- **FR-034**: System MUST show before/after match scores and an ATS compatibility report (format, headings,
  contact placement, keyword coverage and placement, recommendations).
- **FR-035**: System MUST list missing JD keywords as gaps and allow the user to add them to the profile if
  applicable, then regenerate.

**Editing**

- **FR-040**: Users MUST be able to accept, reject, or edit each AI-changed bullet with original shown alongside.
- **FR-041**: Users MUST be able to regenerate a single section and lock bullets or sections against regeneration.
- **FR-042**: System MUST recalculate match score and ATS report after edits, and warn when a user edit adds a
  claim not present in the profile.
- **FR-043**: Each ATS recommendation MUST be classified as `rewrite` (achievable purely by rephrasing/reordering
  content already in the profile, for the summary or experience sections) or `needs_input` (needs a fact, metric,
  skill or keyword the profile lacks). The user MUST be able to apply a `rewrite` recommendation in one action; it
  runs through section regeneration with the same fabrication guardrails and fact checks, keeps locked content,
  creates a new revision, re-scores, records the recommendation as applied, and can be undone by restoring the
  previous revision. If the guardrails leave nothing changeable, nothing is saved and the user is told it could not
  be applied without inventing facts. `needs_input` recommendations MUST NOT write anything: they hand the user to
  the Profile assistant to supply the real facts. Several `rewrite` recommendations MAY be applied together as one
  new revision.

**Design**

- **FR-050**: System MUST offer at least 5 ATS-safe single-column templates and at least 1 designed/creative
  template labelled as less ATS-friendly.
- **FR-051**: System MUST offer at least 8 color themes and at least 6 ATS-safe fonts, plus adjustable font size
  (within a readable range, 9–12 pt body), margins (0.5–1 inch), and section order.
- **FR-052**: System MUST show a live preview that matches the exported PDF.

**PDF Export**

- **FR-060**: System MUST export PDFs with a fully selectable text layer, embedded fonts, standard section
  headings, contact info in the body, and title/author/keywords metadata.
- **FR-061**: ATS-safe templates MUST produce single-column documents whose extracted text preserves reading
  order of all sections, headings, dates, and contact fields.
- **FR-062**: System MUST name exports `Firstname_Lastname_Company_Role.pdf` (sanitized; omit missing parts).
- **FR-063**: System MUST include ALL profile data (every experience with all its bullets, education, certification, project, item and skill) in a generated resume; the AI may rewrite bullets and order/group/label content but MUST NOT drop or condense entries. The target page count is soft: tighten layout first, then allow more pages and report that the target was exceeded.

**Versions**

- **FR-070**: System MUST save each tailored resume as an immutable-content version snapshot linked to its JD,
  design settings, and the profile data used; later edits create a new revision of that resume.
- **FR-071**: Users MUST be able to list, search (company, role, name), rename, duplicate, delete, compare two
  versions, and re-download any version.
- **FR-072**: Users MUST be able to set application status: draft, applied, interviewing, offer, rejected.

### Key Entities

- **User**: account identity (email, credential, timestamps); owns everything below.
- **Session**: a signed-in device session that can be renewed or revoked.
- **Master Profile**: the user's single source of truth; contains contact, headline, summary variants, and
  ordered sections.
- **Profile Entry**: an item in a section (experience, education, skill, certification, project, award,
  publication, volunteer, custom) with its own fields; experience entries contain bullets.
- **Resume Upload**: an uploaded file's metadata, parse status, and extracted draft awaiting review.
- **Job Description**: text plus company/title/URL and its analysis (weighted keywords, seniority).
- **Tailored Resume**: a resume for one JD with a name, application status, and its revisions.
- **Resume Revision**: an immutable snapshot of tailored content (each item linked to its source profile entry),
  design settings, match scores, and ATS report.
- **Design Settings**: template, color theme, font, font size, margins, section order.
- **Template / Theme / Font**: catalog of available designs, with ATS-safe flag.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new user can go from sign-up to a downloaded tailored resume in under 10 minutes when
  uploading an existing resume.
- **SC-002**: Upload parsing correctly captures ≥ 90% of fields (company, title, dates, institution, degree,
  skills) on a benchmark set of at least 20 varied text-based resumes.
- **SC-003**: 100% of resumes exported with ATS-safe templates pass the text-extraction check (all sections,
  headings, dates, contact fields recovered in order) across every template × theme × font combination.
- **SC-004**: 0 fabricated claims (employer, title, date, degree, certification, skill, metric not in the
  profile) on a benchmark of at least 30 profile/JD pairs, including adversarial JDs requesting skills the
  user lacks.
- **SC-005**: Tailoring raises the keyword match score by at least 15 points on average for the benchmark set
  where the profile contains the relevant experience.
- **SC-006**: Tailored resume generation completes in under 60 seconds for 95% of requests; design changes
  appear in preview within 2 seconds.
- **SC-007**: 1-page target is met for 95% of generations with typical profiles (≤ 10 roles).
- **SC-008**: No user can read or modify another user's data (verified by authorization tests on every
  resource type).
- **SC-009**: 80% of test users rate the tailored resume as "ready to send with minor or no edits".

## Assumptions

- Target users are individual job seekers applying online in English; non-English tailoring is out of scope v1.
- Password reset by email and email verification are out of scope for v1 (no email provider yet); users
  change passwords while signed in. Flagged for `/speckit.clarify` if needed at launch.
- Image-only (scanned) resumes are not OCR'd in v1.
- One master profile per user; multiple personas can be handled via summary variants and versions.
- AI processing uses a third-party model provider; profile data is sent to it only for parsing, analysis,
  and generation, and the privacy notice discloses this.
- "100% ATS friendly" is defined operationally as passing the text-extraction round-trip check (SC-003) and the
  ATS compatibility checklist; no vendor-specific ATS certification is implied.
- Fonts offered are license-compatible for embedding in PDFs.
- Out of scope for v1: cover letters, LinkedIn import, team/recruiter accounts, payments, social login, mobile
  app.
- Stakeholder-mandated technical constraints (token-based sessions, agent framework, data store) are recorded
  in the project constitution and plan, not in this spec.
