# Contract: AI Agents & Content Schemas

Agents are defined with `@openai/agents` (`new Agent({ name, instructions, model, outputType })`) and run
through the `AgentRunner` port (`run<T>(agent, input): Promise<T>`). Tests inject `FakeAgentRunner`.
Schemas below are normative; implement them as zod 4 schemas in `backend/src/ai/schemas/`.
All agents receive the **Truthfulness rules** block (see bottom) in instructions.

## 1. ResumeParserAgent — `parse_upload`

- **Input**: extracted resume text (string, ≤ 40 000 chars).
- **Prompt source**: resume-section-builder (section semantics) + parser rules.
- **Output `ProfileDraft`**:

```ts
ProfileDraft = {
  contact: { fullName: F<string>; email?: F<string>; phone?: F<string>; location?: F<string>;
             links: F<{ label: string; url: string }>[] };
  headline?: F<string>;
  summaries: F<string>[];
  experiences: { company: F<string>; title: F<string>; location?: F<string>;
                 startDate: F<YearMonth>; endDate?: F<YearMonth>; isCurrent: boolean;
                 bullets: F<string>[] }[];
  educations: { institution: F<string>; degree?: F<string>; fieldOfStudy?: F<string>;
                startDate?: F<YearMonth>; endDate?: F<YearMonth>; grade?: F<string>; details: string[] }[];
  skills: { name: string; category: 'technical'|'tool'|'soft'|'language'|'domain';
            proficiency?: 'beginner'|'intermediate'|'advanced'|'expert'; confidence: number }[];
  certifications: { name: F<string>; issuer?: F<string>; issueDate?: F<YearMonth> }[];
  projects: { name: F<string>; description?: F<string>; bullets: string[]; url?: F<string> }[];
  otherItems: { type: 'award'|'publication'|'volunteer'|'custom'; sectionTitle: string;
                title: string; subtitle?: string; date?: YearMonth; description?: string }[];
}
F<T> = { value: T; confidence: number /* 0..1 */ }      // < 0.7 → highlighted in review UI
YearMonth = string  // "YYYY-MM" or "YYYY"
```

- **Rules**: extract only text present in the input; never infer missing dates; unknown → omit.

## 2. JdAnalyzerAgent — `analyze_jd`

- **Input**: `{ title?, company?, text }`. **Model**: gpt-4.1-mini.
- **Prompt source**: resume-ats-optimizer "Step 1: Extract Job Description Keywords".
- **Output `JdAnalysis`**:

```ts
JdAnalysis = {
  roleTitle: string; seniority: 'intern'|'entry'|'mid'|'senior'|'lead'|'manager'|'director'|'executive';
  keywords: { term: string; category: 'hard_skill'|'tool'|'soft_skill'|'certification'|'responsibility'|'domain';
              importance: 'required'|'preferred'|'mentioned'; synonyms: string[] }[];   // 10–60 items
  responsibilities: string[];   // top 5–10, verbatim-ish
  summary: string;              // ≤ 300 chars, for UI
}
```

Post-processing in code: dedupe by normalized term, merge synonyms with the global synonym map.

## 3. SectionBuilderAgent — `tailor_resume` step 1

- **Input**: `ProfileDigest` (profile with stable ids; bullets abbreviated) + `JdAnalysis` + `targetPages`.
- **Prompt source**: resume-section-builder (summary framework, section order by career stage/role type,
  skills organization).
- **Output `SectionPlan`**:

```ts
SectionPlan = {
  careerStage: 'student'|'entry'|'mid'|'senior'|'executive'|'career_change';
  sectionOrder: SectionKey[];   // subset of profile section keys
  summary: { text: string; sourceRefs: SourceRef[] };     // 2–4 sentences
  experiences: { entryId: string; relevance: number /*0..1*/; maxBullets: number; condense: boolean }[];
  skills: { skillIds: string[]; grouping: { label: string; skillIds: string[] }[] };
  projects: { entryId: string; relevance: number }[];
  educationIds: string[]; certificationIds: string[]; itemIds: string[];
}
SourceRef = { type: 'experience'|'bullet'|'education'|'skill'|'certification'|'project'|'item'|'summary'; id: string }
SectionKey = 'summary'|'experience'|'skills'|'education'|'projects'|'certifications'|'awards'|'publications'|'volunteer'|`custom:${string}`
```

Code validation: every id must exist in the user's profile (else dropped + logged to guardrail report).

## 4. BulletWriterAgent — `tailor_resume` step 2 (parallel per selected experience/project)

- **Input**: `{ entry: { id, company, title, bullets: {id, text, metrics?}[] }, jdKeywords, maxBullets,
  lockedBulletIds }`.
- **Prompt source**: resume-bullet-writer (X-Y-Z, STAR/CAR, power verbs, quantification) + resume-ats-optimizer
  (keyword placement, natural usage, no stuffing).
- **Output**:

```ts
BulletRewrite = { bullets: { text: string; sourceBulletIds: string[]; keywordsUsed: string[] }[] }
```

- **Output guardrail**: `FactCheckAgent` (gpt-4.1-mini) via SDK `outputGuardrails`; tripwire → one retry
  with feedback, then fall back to original bullets for that entry.

## 5. AtsOptimizerAgent — `tailor_resume` step 4

- **Input**: rendered plain-text resume, `JdAnalysis`, deterministic `KeywordReport`, deterministic
  `FormatChecks`.
- **Prompt source**: resume-ats-optimizer ("Analysis Output Format", "Common ATS Failure Patterns").
- **Output**: `{ recommendations: { severity: 'high'|'medium'|'low'; message: string; section?: SectionKey }[] }`
  — advisory only; it may suggest adding a missing skill **to the profile if the user has it**, never to
  the resume directly.

## 6. FactCheckAgent (guardrail)

- **Input**: `{ sources: string[], rewritten: string }`.
- **Output**: `{ supported: boolean; issues: { claim: string; reason: string }[] }`.

## Deterministic services (no LLM)

- `MatchScoreService.score(analysis, corpus) → KeywordReport { score, matched[], missing[], placement }`
- `FabricationGuardrail.check(content, profile) → { ok, violations: { path, rule, detail }[] }`
  rules: `NUMBER_NOT_IN_SOURCE`, `SKILL_NOT_IN_PROFILE`, `UNKNOWN_PROPER_NOUN`, `FOREIGN_SOURCE_REF`,
  `UNKNOWN_ENTRY_ID`.
- `FormatChecks.run(templateId, content, pdfText) → { checks: { id, passed, message }[] }` (headings,
  contact in body, extraction round-trip, length, date consistency).

## ResumeContent (stored in `resume_revisions.content`)

```ts
ResumeContent = {
  header: { fullName; headline?; email?; phone?; location?; links: { label; url }[] };   // copied from profile
  summary?: { text: string; sourceRefs: SourceRef[]; status: ItemStatus; original?: string; locked: boolean };
  sections: Section[];
  omitted: { path: string; reason: 'page_fit'|'low_relevance'|'guardrail' }[];
}
Section =
  | { key: 'experience'; title: string; locked: boolean; items: {
        entryId; company; title; location?; startDate; endDate?; isCurrent; condensed: boolean;
        bullets: Bullet[] }[] }
  | { key: 'projects'; title; locked; items: { entryId; name; url?; bullets: Bullet[] }[] }
  | { key: 'skills'; title; locked; groups: { label: string; skills: { id; name }[] }[] }
  | { key: 'education'|'certifications'|'awards'|'publications'|'volunteer'|`custom:${string}`; title; locked;
      items: { entryId; lines: string[] /* copied fields, code-formatted */ }[] }
Bullet = { id: string; text: string; original: string; sourceBulletIds: string[];
           status: ItemStatus; keywordsUsed: string[]; locked: boolean; unverified?: boolean }
ItemStatus = 'ai'|'accepted'|'rejected'|'edited'|'original'
```

Section titles are fixed standard names per key (Experience, Skills, Education, Projects, Certifications,
Awards, Publications, Volunteer Experience, Summary); custom sections use the user's title.

## Truthfulness rules (injected into every writing agent)

```text
- Use ONLY facts in the provided profile data. Never add employers, titles, dates, degrees, certifications,
  skills, tools, technologies, numbers, percentages, team sizes, or outcomes that are not in the sources.
- You may rephrase, reorder, merge closely related bullets from the SAME role, choose stronger verbs, and
  mirror JD terminology ONLY for skills already present in the sources.
- If a JD keyword is not supported by the sources, do not use it. It will be reported as a gap.
- Every bullet must list the source bullet ids it is based on.
- Do not inflate scope (e.g., "contributed" must not become "led").
```
