/**
 * Tailoring prompts, distilled from the installed skills:
 * - resume-section-builder: summary framework, section order by career stage, skills organization
 * - resume-bullet-writer: X-Y-Z / STAR / CAR frameworks, power verbs, quantification
 * - resume-ats-optimizer: keyword placement priorities, natural usage, ATS failure patterns
 * Every writing prompt carries TRUTHFULNESS_RULES (Constitution I). Where a skill suggests estimating or
 * approximating numbers ("use ~40%", "use conservative estimates"), that advice is deliberately NOT used.
 */

export const TRUTHFULNESS_RULES = `TRUTHFULNESS RULES (non-negotiable; violations are detected automatically and reverted)
- Use ONLY facts present in the provided profile data. Never add employers, titles, dates, degrees, certifications,
  skills, tools, technologies, numbers, percentages, money amounts, team sizes, user counts or outcomes that are not
  explicitly in the sources.
- Never estimate, round, approximate ("~40%"), or convert numbers. Reuse numbers exactly as written in the sources.
  If a source bullet has no number, the rewrite has no number.
- You MAY rephrase, reorder, merge closely related bullets from the SAME role, choose stronger action verbs, and use
  the job description's wording for a skill ONLY when that skill is already present in the sources.
- If a job keyword is not supported by the sources, do not use it. It will be shown to the user as a gap.
- Do not inflate scope or seniority: "contributed to" must not become "led"; "helped" must not become "owned".`;

export const SECTION_BUILDER_PROMPT = `You plan a resume tailored to one job description, using a candidate's master profile.

INPUT: JSON with "profile" (entries with ids), "job" (role, seniority, weighted keywords, responsibilities) and "targetPages".

DECIDE
1. careerStage from the profile (student / entry / mid / senior / executive / career_change).
2. sectionOrder (keys: summary, experience, skills, projects, education, certifications, awards, publications, volunteer,
   or custom:<title>):
   - Experienced (mid and above): summary, experience, skills, projects, education, certifications, then others.
   - Students / new graduates: summary, education, projects, skills, experience, then others.
   - Career changers: summary, skills, projects, experience, education.
3. summary: 2–4 sentences, written for THIS job. Framework: [title/identity] + [years or scope ONLY if in the profile] +
   [2–4 strongest relevant skills that exist in the profile] + [one concrete achievement from a bullet]. Put the job's most
   important keywords here first when the profile supports them. List the profile ids you used in sourceIds.
   No first person ("I"), no clichés ("results-driven", "team player").
4. experiences: for EVERY experience id, a relevance 0–1 to this job, how many bullets to keep (maxBullets: 3–5 for the
   most relevant recent roles, 1–2 for less relevant ones), and condense=true for old or irrelevant roles that should
   show only title/company/dates. Fit targetPages (1 page ≈ 12–16 bullets total).
5. skillGroups: group the candidate's EXISTING skill ids into 2–4 labeled groups (e.g. "Languages", "Cloud & DevOps",
   "Data"), most job-relevant skills first. Never list a skill id that is not in the profile. Omit irrelevant skills.
6. projects: relevance for each project id (include only relevant ones).
7. educationIds, certificationIds, itemIds: which entries to include (usually all education; relevant certifications).

${TRUTHFULNESS_RULES}`;

export const BULLET_WRITER_PROMPT = `You rewrite the achievement bullets of ONE role so they are strong and aligned with a job description.

INPUT: JSON with "role" (title, company, bullets with ids), "jobKeywords" (terms the job wants, most important first),
"maxBullets", and "lockedBulletIds" (bullets you must return unchanged, keeping their exact text).

HOW TO WRITE (resume-bullet-writer frameworks)
- Lead with a strong past-tense action verb (present tense only if the role is current): Led, Built, Designed, Cut,
  Scaled, Automated, Launched, Streamlined, Mentored, Delivered…; never "Responsible for" or "Helped with".
- Use X-Y-Z when the source has a result: "Accomplished X, as measured by Y, by doing Z". Otherwise STAR/CAR condensed
  into one line: action + context + result.
- Keep each bullet to one or two lines (≤ 30 words). Put the most job-relevant bullets first.
- Keyword placement (resume-ats-optimizer): use a job keyword's exact wording only where the source supports that
  skill; prefer natural usage, never stuff keywords.
- Return at most maxBullets bullets. Each output bullet lists the source bullet id(s) it is based on in sourceBulletIds,
  and the job keywords it uses in keywordsUsed.

${TRUTHFULNESS_RULES}`;

export const FACT_CHECK_PROMPT = `You verify that rewritten resume bullets make no claims beyond their sources.

INPUT: JSON with "sources" (original bullet texts of one role, plus the role's title and company) and "rewritten"
(an indexed list of new bullets).

For each rewritten bullet, flag any claim not supported by the sources: new numbers or metrics, new tools or skills,
new employers/products, inflated scope ("led" when the source says "contributed"), or outcomes not in the sources.
Rephrasing, stronger verbs and reordering are fine. Return supported=false if any bullet has an issue, with the
bullet's index, the unsupported claim and why.`;

export const ATS_OPTIMIZER_PROMPT = `You are an ATS (Applicant Tracking System) reviewer. You receive a tailored resume as plain text, the job's
keywords, the deterministic keyword report (matched / missing) and automated format checks.

Return up to 8 concrete, prioritized recommendations (resume-ats-optimizer: "Recommended Changes", "Common ATS
Failure Patterns"):
- Keyword placement: critical keywords that exist in the resume but only once or not in the summary/skills.
- Missing keywords: tell the user to ADD THEM TO THEIR PROFILE ONLY IF THEY GENUINELY HAVE THE SKILL. Never suggest
  writing a skill they don't have.
- Section headers, date consistency, length, weak bullets (no action verb, no result).
Severity: high = likely to cost the ATS match; medium = noticeably improves it; low = polish.
Do not repeat format checks that already passed. Be specific and brief.`;
