import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const FIXTURES = join(__dirname, '..', '..', 'backend', 'test', 'fixtures');
const PASSWORD = 'correct-horse-battery';
const JD = `Backend Engineer, Streaming Platform

We build the event backbone for a payments company.

Requirements:
- Production experience with Kafka
- GraphQL APIs
`;

async function gaugeScore(page: Page): Promise<number> {
  const gauge = page.getByRole('img', { name: /Profile match: \d+ out of 100/ });
  await expect(gauge).toBeVisible({ timeout: 30_000 });
  const label = (await gauge.getAttribute('aria-label')) ?? '';
  return Number(/(\d+) out of/.exec(label)?.[1]);
}

async function matchPercent(page: Page): Promise<number> {
  const text = await page.getByTestId('assistant-match').textContent();
  return Number(text?.replace('%', ''));
}

test('close job gaps with the profile assistant: approve, edit, decline, remove, persist, clear', async ({ page }) => {
  test.setTimeout(120_000);
  const visibleLabel = (name: string, exact = false) => page.getByLabel(name, { exact }).filter({ visible: true });

  await page.goto('/register');
  await visibleLabel('Email').fill(`assistant.${Date.now()}@example.com`);
  await visibleLabel('Password', true).fill(PASSWORD);
  await visibleLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/profile');
  await visibleLabel('Resume file').setInputFiles(join(FIXTURES, 'resumes', 'sample-swe.pdf'));
  await expect(visibleLabel('Full name', true)).toHaveValue('Jordan Rivera', {
    timeout: 30_000,
  });
  await page.getByRole('button', { name: /^Import \d+ items into my profile$/ }).click();
  await expect(page).toHaveURL(/\/profile$/);

  await page.goto('/jobs');
  await visibleLabel('Job title').fill('Backend Engineer');
  await visibleLabel('Company').fill('Globex');
  await visibleLabel('Job description').fill(JD);
  await page.getByRole('button', { name: 'Analyze job' }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/);

  const jobBefore = await gaugeScore(page);

  // Entry point: the gap notice opens the assistant focused on this job: kickoff + one pending "Add skill" card per missing keyword.
  await page.getByRole('button', { name: 'Close the gaps with the assistant' }).click({ timeout: 30_000 });
  const panel = page.getByRole('dialog', { name: 'Profile assistant' });
  await expect(panel).toBeVisible();
  const log = panel.getByRole('log', { name: 'Conversation' });
  await expect(log).toContainText(/Your profile matches \d+%/);
  await expect(log).toContainText(/I found \d+ missing keywords? \(\d+ required\)/);
  await expect(log).toContainText('Approve the ones you genuinely have and reject the rest');
  const before = await matchPercent(page);
  const composer = panel.getByLabel('Message the assistant');
  const skillCards = panel.getByRole('article', { name: 'Add skill' });
  const kafka = skillCards.filter({ hasText: 'Kafka' });
  const graphql = skillCards.filter({ hasText: 'GraphQL' });
  await expect(kafka).toHaveCount(1);
  await expect(graphql).toHaveCount(1);
  const gapCount = await skillCards.count();
  expect(gapCount).toBeGreaterThanOrEqual(2);
  for (const card of [kafka, graphql]) {
    await expect(card).toContainText('Required by this job.');
    await expect(card).toContainText("Approve only if you've genuinely used it.");
    await expect(card.getByRole('button', { name: 'Approve' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Reject' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  }
  expect(await matchPercent(page)).toBe(before); // nothing changes until approved

  // Free-form: "I used X at Acme …" → bullet card (Edit allowed) → edit + approve.
  await composer.fill('At Acme Cloud I built Kafka consumers for billing events');
  await panel.getByRole('button', { name: 'Send' }).click();
  const bulletCard = panel.getByRole('article', { name: /^Add bullet to .+ at Acme Cloud$/ });
  await expect(bulletCard).toContainText(/Kafka/);
  // The pending Kafka gap card is not duplicated by the free-form message.
  await expect(kafka).toHaveCount(1);
  await bulletCard.getByRole('button', { name: 'Edit' }).click();
  await bulletCard.getByLabel('Bullet text').fill('Built Kafka consumers that process billing events at Acme Cloud');
  await bulletCard.getByRole('button', { name: 'Save & approve' }).click();
  await expect(bulletCard).toContainText('Applied');

  // Approve a gap card → skill added, score rises.
  await kafka.getByRole('button', { name: 'Approve' }).click();
  await expect(kafka).toContainText('Applied');
  await expect.poll(() => matchPercent(page)).toBeGreaterThan(before);

  // Reject a gap card → declined, stays a gap.
  const afterApprove = await matchPercent(page);
  await graphql.getByRole('button', { name: 'Reject' }).click();
  await expect(graphql).toContainText(/Rejected|Declined/);
  expect(await matchPercent(page)).toBe(afterApprove);

  // Free-form removal, rejected.
  await composer.fill('remove Kafka');
  await composer.press('Enter');
  const removeCard = panel.getByRole('article', { name: 'Remove skill' });
  await removeCard.getByRole('button', { name: 'Reject' }).click();
  await expect(removeCard).toContainText('Rejected');

  // The job page reflects the approved changes live; the declined keyword stays missing.
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await expect(panel).toBeHidden();
  await expect.poll(() => gaugeScore(page)).toBeGreaterThan(jobBefore);
  await expect(page.getByText('Kafka (matched', { exact: false })).toBeAttached();
  await expect(page.getByRole('button', { name: /GraphQL.*ask the assistant/ })).toBeVisible();

  // Reload: same conversation, card states preserved.
  await page.reload();
  await page.getByRole('button', { name: 'Profile assistant' }).click();
  await expect(log).toContainText(/I found \d+ missing keywords?/);
  await expect(panel.getByRole('article')).toHaveCount(gapCount + 2); // gap cards + bullet + remove
  await expect(kafka).toContainText('Applied');
  await expect(graphql).toContainText(/Rejected|Declined/);
  await expect(bulletCard).toContainText('Applied');
  await expect(removeCard).toContainText('Rejected');

  // Clear starts over with a fresh kickoff + gap cards (Kafka stays in the profile; the declined GraphQL is a gap again).
  page.once('dialog', (d) => void d.accept());
  await panel.getByRole('button', { name: 'Clear' }).click();
  await expect(log).toContainText(/I found \d+ missing keywords?/);
  await expect(graphql).toHaveCount(1);
  await expect(graphql.getByRole('button', { name: 'Approve' })).toBeVisible();
  await expect(kafka).toHaveCount(0);
  await expect(panel.getByRole('article', { name: /^Add bullet/ })).toHaveCount(0);

  // A missing keyword chip opens the assistant with a prefilled draft.
  await panel.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: /GraphQL.*ask the assistant/ }).click();
  await expect(composer).toHaveValue('About GraphQL: ');
});
