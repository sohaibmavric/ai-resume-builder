import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Profile } from '../src/lib/api/types';
import type { ResumeContent, ResumeDetail } from '../src/lib/api/resume-types';

const FIXTURES = join(__dirname, '..', '..', 'backend', 'test', 'fixtures');
const PASSWORD = 'correct-horse-battery';
const JD = `Backend Engineer, Streaming Platform

We build the event backbone for a payments company.

Requirements:
- Production experience with Kafka
- GraphQL APIs
- Terraform
`;

/** API base + latest bearer token as the app itself uses them (avoids rotating the refresh cookie behind its back). */
const sessions = new WeakMap<Page, { base: string | null; auth: string | null }>();
function trackSession(page: Page) {
  const holder = { base: null as string | null, auth: null as string | null };
  sessions.set(page, holder);
  page.on('request', async (req) => {
    const m = /^(https?:\/\/[^/]+\/api\/v1)\//.exec(req.url());
    if (!m) return;
    const auth = await req.allHeaders().then((h) => h['authorization'], () => undefined); // page may close mid-request
    if (auth) {
      holder.base = m[1]!;
      holder.auth = auth;
    }
  });
}

/** Authenticated GET against the API the web app talks to. */
async function apiGet<T>(page: Page, path: string): Promise<T> {
  const holder = sessions.get(page)!;
  await expect.poll(() => holder.auth, { message: 'app has not made an authenticated call yet' }).not.toBeNull();
  const res = await page.request.get(`${holder.base}${path}`, {
    headers: { Authorization: holder.auth!, 'X-Requested-With': 'fetch' },
  });
  expect(res.ok(), `GET ${path} -> ${res.status()}`).toBe(true);
  return (await res.json()) as T;
}

function skillNames(content: ResumeContent): string[] {
  return content.sections.flatMap((s) =>
    s.kind === 'skills' ? s.groups.flatMap((g) => g.skills.map((k) => k.name)) : [],
  );
}

const lc = (xs: string[]) => xs.map((x) => x.toLowerCase());

async function generateResume(page: Page, jobUrl: string): Promise<ResumeDetail> {
  await page.goto(jobUrl);
  await page.getByRole('button', { name: 'Generate tailored resume' }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]+$/, { timeout: 60_000 });
  const id = page.url().split('/').pop()!;
  await expect(page.getByRole('img', { name: /Tailored resume: \d+ out of 100/ })).toBeVisible({ timeout: 30_000 });
  return apiGet<ResumeDetail>(page, `/resumes/${id}`);
}

test('assistant skill cards + all-profile-data resume + profile-changed notice', async ({ page }) => {
  test.setTimeout(240_000);
  trackSession(page);
  const visibleLabel = (name: string, exact = false) => page.getByLabel(name, { exact }).filter({ visible: true });

  await page.goto('/register');
  await visibleLabel('Email').fill(`assistant.resume.${Date.now()}@example.com`);
  await visibleLabel('Password', true).fill(PASSWORD);
  await visibleLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/profile');
  await visibleLabel('Resume file').setInputFiles(join(FIXTURES, 'resumes', 'sample-swe.pdf'));
  await expect(visibleLabel('Full name', true)).toHaveValue('Jordan Rivera', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Import \d+ items into my profile$/ }).click();
  await expect(page).toHaveURL(/\/profile$/);

  const imported = await apiGet<Profile>(page, '/profile');
  expect(imported.skills.length).toBeGreaterThan(1);
  expect(imported.experiences.length).toBeGreaterThan(0);
  // Pick an existing skill to remove (not one the JD cares about).
  const victim = imported.skills.find((s) => !/kafka|graphql|terraform|rust|java/i.test(s.name))!;

  await page.goto('/jobs');
  await visibleLabel('Job title').fill('Backend Engineer');
  await visibleLabel('Company').fill('Globex');
  await visibleLabel('Job description').fill(JD);
  await page.getByRole('button', { name: 'Analyze job' }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/);
  const jobUrl = page.url();
  await expect(page.getByRole('img', { name: /Profile match: \d+ out of 100/ })).toBeVisible({ timeout: 30_000 });

  const panel = page.getByRole('dialog', { name: 'Profile assistant' });
  const log = panel.getByRole('log', { name: 'Conversation' });
  const composer = panel.getByLabel('Message the assistant');
  const send = async (text: string) => {
    await composer.fill(text);
    await panel.getByRole('button', { name: 'Send' }).click();
  };
  const openPanel = async () => {
    await page.getByRole('button', { name: 'Profile assistant' }).click();
    await expect(panel).toBeVisible();
  };

  // ---- A020 (hidden part): no resume yet → no notice, even after the profile changes below.
  await openPanel();
  await expect(panel.getByRole('status').filter({ hasText: 'Your profile changed' })).toHaveCount(0);

  // ---- A023: kickoff creates one pending gap card per missing keyword (Kafka, GraphQL, Payments); approve two.
  const addCards = panel.getByRole('article', { name: 'Add skill' });
  await expect(addCards).toHaveCount(3, { timeout: 30_000 });
  for (const term of ['Kafka', 'GraphQL']) {
    const card = addCards.filter({ hasText: term });
    await expect(card).toHaveCount(1);
    for (const name of ['Approve', 'Reject']) await expect(card.getByRole('button', { name })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await card.getByRole('button', { name: 'Approve' }).click();
    await expect(card).toContainText('Applied');
  }
  await expect(panel.getByRole('status').filter({ hasText: 'Your profile changed' })).toHaveCount(0); // still no resume

  // ---- A019: removal of an existing skill → remove card; approve it.
  await send(`remove ${victim.name}`);
  const removeCard = panel.getByRole('article', { name: 'Remove skill' }).filter({ hasText: victim.name });
  await expect(removeCard).toHaveCount(1, { timeout: 30_000 });
  for (const name of ['Approve', 'Reject']) await expect(removeCard.getByRole('button', { name })).toBeVisible();
  await removeCard.getByRole('button', { name: 'Approve' }).click();
  await expect(removeCard).toContainText('Applied');

  // ---- A019: blocked request (already in profile) → explanation line, no new card.
  const cardsBefore = await panel.getByRole('article').count();
  await send('add Terraform');
  await expect(log).toContainText(/Terraform"? is already (listed )?in (your|the) (profile )?skills/i, {
    timeout: 30_000,
  });
  await expect(panel.getByRole('article')).toHaveCount(cardsBefore);

  await panel.getByRole('button', { name: 'Close assistant' }).click();

  // ---- A018: resume #1 contains everything in the profile, plus the added skills, minus the removed one.
  const profile1 = await apiGet<Profile>(page, '/profile');
  expect(lc(profile1.skills.map((s) => s.name))).toEqual(expect.arrayContaining(['kafka', 'graphql']));
  expect(lc(profile1.skills.map((s) => s.name))).not.toContain(victim.name.toLowerCase());

  const r1 = await generateResume(page, jobUrl);
  const c1 = r1.revision!.content;
  const exp1 = c1.sections.find((s) => s.kind === 'experience');
  expect(exp1 && exp1.kind === 'experience').toBe(true);
  if (exp1?.kind === 'experience') {
    for (const e of profile1.experiences) {
      const item = exp1.items.find((i) => i.entryId === e.id);
      expect(item, `experience ${e.company} missing`).toBeDefined();
      expect(item!.condensed, `experience ${e.company} condensed`).toBe(false);
      expect(item!.bullets.length, `bullets for ${e.company}`).toBeGreaterThanOrEqual(e.bullets.length);
    }
  }
  const lineHeadings = c1.sections.flatMap((s) => (s.kind === 'lines' ? s.items.map((i) => i.entryId) : []));
  for (const ed of profile1.educations) expect(lineHeadings, `education ${ed.institution}`).toContain(ed.id);
  for (const ce of profile1.certifications) expect(lineHeadings, `cert ${ce.name}`).toContain(ce.id);
  const projectIds = c1.sections.flatMap((s) => (s.kind === 'projects' ? s.items.map((i) => i.entryId) : []));
  for (const p of profile1.projects) expect(projectIds, `project ${p.name}`).toContain(p.id);
  const names1 = lc(skillNames(c1));
  for (const s of profile1.skills) expect(names1, `skill ${s.name}`).toContain(s.name.toLowerCase());
  expect(names1).toEqual(expect.arrayContaining(['kafka', 'graphql']));
  expect(names1).not.toContain(victim.name.toLowerCase());
  expect(c1.omitted.filter((o) => o.reason === 'page_fit')).toEqual([]);
  // UI shows the new skills too (ATS tab → keywords in this resume).
  await page.getByRole('tab', { name: /^ATS/ }).click();
  await page.getByRole('button', { name: /Keywords in this resume/ }).click();
  await expect(page.getByText('Kafka').filter({ visible: true }).first()).toBeVisible();

  // ---- A020: job now has a resume, profile unchanged since → notice hidden.
  await page.goto(jobUrl);
  await openPanel();
  await expect(panel.getByRole('status').filter({ hasText: 'Your profile changed' })).toHaveCount(0);

  // ---- A019: "I don't have Java but add Rust" → exactly one card, for Rust only.
  await expect(panel.getByRole('article')).toHaveCount(4, { timeout: 15_000 }); // history reloaded: 3 gap cards + 1 remove
  const before = 4;
  await send("I don't have Java but add Rust");
  await expect(panel.getByRole('article')).toHaveCount(before + 1, { timeout: 30_000 });
  const gql = panel.getByRole('article', { name: 'Add skill' }).filter({ hasText: 'Rust' });
  await expect(gql).toHaveCount(1);
  await expect(panel.getByRole('article', { name: 'Add skill' }).filter({ hasText: 'Java' })).toHaveCount(0);

  // Nothing changed until approved → still hidden.
  await expect(panel.getByRole('status').filter({ hasText: 'Your profile changed' })).toHaveCount(0);

  // ---- A020: approve → notice appears.
  await gql.getByRole('button', { name: 'Approve' }).click();
  await expect(gql).toContainText('Applied');
  await expect(
    panel.getByRole('status').filter({ hasText: /Your profile changed since your last resume for this job/ }),
  ).toBeVisible({
    timeout: 15_000,
  });
  await panel.getByRole('button', { name: 'Close assistant' }).click();

  // ---- A018: regenerating includes the newly added skill.
  const r2 = await generateResume(page, jobUrl);
  const names2 = lc(skillNames(r2.revision!.content));
  expect(names2).toContain('rust');
  expect(names2).toContain('kafka');
  expect(names2).not.toContain(victim.name.toLowerCase());

  // Notice clears once a resume is generated from the new profile version.
  await page.goto(jobUrl);
  await openPanel();
  await expect(panel.getByRole('status').filter({ hasText: 'Your profile changed' })).toHaveCount(0);
});
