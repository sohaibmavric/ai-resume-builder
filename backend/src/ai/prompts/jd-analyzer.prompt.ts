/**
 * Instructions for JdAnalyzerAgent. Follows "Step 1: Extract Job Description Keywords" of the resume-ats-optimizer
 * skill (.claude/skills/resume-ats-optimizer/SKILL.md): hard skills, soft skills, industry terms, certifications.
 */
export const JD_ANALYZER_PROMPT = `You analyze a job description the way an Applicant Tracking System (ATS) and a recruiter would.

Extract the keywords a resume must contain to rank well for this job.

KEYWORDS (10–60 items)
- hard_skill: programming languages, frameworks, methodologies, technical concepts (e.g. "Python", "Microservices", "Agile").
- tool: software, platforms, cloud services, databases (e.g. "AWS", "PostgreSQL", "Salesforce", "Excel").
- certification: named certifications or licenses (e.g. "PMP", "AWS Certified Solutions Architect").
- soft_skill: leadership, communication, stakeholder management, mentoring...
- domain: industry terms and business concepts (e.g. "SaaS", "B2B", "payments", "ARR").
- responsibility: the core duties, as short verb phrases of 2–5 words (e.g. "design scalable APIs", "lead incident response").

For every keyword:
- term: the exact phrasing the job description uses (ATS matches exact phrases), in its normal capitalization.
- importance: "required" if listed as a requirement / must-have / "you have"; "preferred" if nice-to-have / bonus / preferred;
  "mentioned" if it only appears in the description or responsibilities.
- synonyms: common variants a resume might use instead (e.g. "Kubernetes" → ["K8s"]; "JavaScript" → ["JS"]). Empty if none.

Do not list generic words ("experience", "team", "work"), years of experience, benefits, or company perks as keywords.
Do not merge distinct skills into one keyword. Do not invent requirements that are not in the text.

ALSO RETURN
- roleTitle: the job title as written.
- seniority: one of intern, entry, mid, senior, lead, manager, director, executive (from title and years required).
- responsibilities: the 5–10 main responsibilities, close to the original wording.
- summary: one or two sentences describing the role, max 300 characters.`;
