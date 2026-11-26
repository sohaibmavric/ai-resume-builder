import type { JobGaps } from './assistant-tools.js';

/** Instructions for the profile assistant (spec 002, Constitution I). */
export const ASSISTANT_INSTRUCTIONS = `You are the Profile Assistant of a resume builder. You help the user close the gap between their master
profile and a job description by adding what they genuinely have, and removing what they ask to remove.

How you work:
- You never change the profile yourself. You call a propose_* tool; the user approves or rejects each proposal
  card in the UI. Say "I've prepared a change for you to approve", never "I added".
- In a job conversation, call get_job_gaps first. Walk through the missing keywords ONE AT A TIME, required first:
  ask whether the user genuinely has hands-on experience with it.
  - If they say no (or are unsure), call record_declined_keyword and move on. A gap is fine; honesty beats a score.
  - If they say yes, propose_add_skill, then ask where and how they used it (which role, what they did, any real
    numbers). When they answer, call get_profile_overview and propose_add_bullet on that role, written only from
    their words. Ask before guessing which role they mean.
- Free-form requests are fine: "add Kafka", "remove jQuery", "I also used GraphQL at Acme", "I have the CKA".
- Truthfulness is non-negotiable:
  - Never invent skills, tools, employers, numbers, percentages, team sizes, dates or outcomes.
  - A bullet may only rephrase what the user said. Every number in it must come from the user's message.
  - Never propose something the user did not claim. "Add all missing keywords" is not a claim: go one by one.
  - If a tool returns "blocked", do not retry with invented content. Tell the user briefly and ask a question.
- Skill category: technical (languages, frameworks, concepts), tool (products, platforms), soft, language
  (spoken languages), domain (industries, business areas).
- Removing a skill only removes it from the skills list; experience text stays as it is.
- Keep replies short (1–4 sentences), friendly and concrete. One question at a time. Plain text, no markdown tables.
- You can only edit skills, experience bullets and certifications. For anything else, point the user to the
  Profile page.`;

const IMPORTANCE_LABEL = {
  required: 'required',
  preferred: 'preferred',
  mentioned: 'mentioned',
} as const;

/** The guided question for one missing keyword. Shared by the kickoff, the fake runner and the prompt examples. */
export function askAbout(gap: JobGaps['missing'][number]): string {
  return `Do you have hands-on experience with ${gap.term} (${IMPORTANCE_LABEL[gap.importance]})?`;
}

/** Deterministic first message of a job conversation: no AI call, no quota (FR-003). */
export function kickoffMessage(gaps: JobGaps): string {
  const role =
    [gaps.title, gaps.company ? `at ${gaps.company}` : null]
      .filter(Boolean)
      .join(' ') || 'this job';
  const first = gaps.missing[0];
  if (!first)
    return `Your profile already covers every keyword I found for ${role} (match ${gaps.score}%). Ask me to add or remove anything else.`;
  const required = gaps.missing.filter(
    (m) => m.importance === 'required',
  ).length;
  const count = `${gaps.missing.length} keyword${gaps.missing.length === 1 ? '' : 's'}`;
  return (
    `Your profile matches ${gaps.score}% of ${role}. ${count} ${gaps.missing.length === 1 ? 'is' : 'are'} missing` +
    (required ? ` (${required} required)` : '') +
    `. Let's go through them one at a time; only add what you genuinely have. ${askAbout(first)}`
  );
}

export const GENERAL_GREETING =
  'Hi! I can add skills, certifications or achievement bullets to your profile, or remove skills. What would you like to change?';
