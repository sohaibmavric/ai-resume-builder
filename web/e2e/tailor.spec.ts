import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FIXTURES = join(__dirname, '..', '..', 'backend', 'test', 'fixtures');
const RESUME = join(FIXTURES, 'resumes', 'sample-swe.pdf');
const JD = readFileSync(join(FIXTURES, 'jds', 'backend-engineer.txt'), 'utf8');
const PASSWORD = 'correct-horse-battery';

test('import a resume, analyze a job, generate a tailored ATS-friendly PDF', async ({ page }) => {
  test.setTimeout(120_000);
  const visibleLabel = (name: string, exact = false) => page.getByLabel(name, { exact }).filter({ visible: true });

  // Account + profile from the sample resume.
  await page.goto('/register');
  await visibleLabel('Email').fill(`tailor.${Date.now()}@example.com`);
  await visibleLabel('Password', true).fill(PASSWORD);
  await visibleLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/profile');
  await visibleLabel('Resume file').setInputFiles(RESUME);
  await expect(visibleLabel('Full name', true)).toHaveValue('Jordan Rivera', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Import \d+ items into my profile$/ }).click();
  await expect(page).toHaveURL(/\/profile$/);

  // Job description → analysis.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Jobs', exact: true }).click();
  await visibleLabel('Job title').fill('Senior Backend Engineer');
  await visibleLabel('Company').fill('PayCo');
  await visibleLabel('Job description').fill(JD);
  await page.getByRole('button', { name: 'Analyze job' }).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]+$/);
  await expect(page.getByRole('img', { name: /Profile match: \d+ out of 100/ })).toBeVisible({ timeout: 30_000 });
  // Honest gaps: Kafka is wanted but not in the profile.
  await expect(page.getByText('Kafka').filter({ visible: true }).first()).toBeVisible();

  // Generate with a non-default design.
  await page.getByText('Left-aligned header with an accent color').click();
  await expect(page.getByRole('radio', { name: /^Modern/ })).toBeChecked();
  await page.getByRole('button', { name: 'Generate tailored resume' }).click();
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]+$/, { timeout: 60_000 });

  await expect(page.getByRole('heading', { name: 'PayCo – Senior Backend Engineer' })).toBeVisible();
  await expect(page.getByRole('img', { name: /Tailored resume: \d+ out of 100/ })).toBeVisible();
  // Format checks live in the ATS tab (collapsed while everything passes).
  await page.getByRole('tab', { name: /^ATS/ }).click();
  const formatChecks = page.getByRole('button', { name: /Format checks/ });
  if ((await formatChecks.getAttribute('aria-expanded')) !== 'true') await formatChecks.click();
  await expect(page.getByText('All text is selectable and extracts in order').filter({ visible: true })).toBeVisible();
  await expect(page.getByTitle('Resume preview').filter({ visible: true })).toBeVisible({ timeout: 30_000 });

  // A025: apply a rewrite recommendation, then undo it.
  const revisionLabel = page.getByText(/· revision \d+ ·/).filter({ visible: true });
  await expect(revisionLabel).toContainText('revision 1 ·');
  const applyRewrite = page.getByRole('button', { name: /^Apply: Lead the summary/ });
  await applyRewrite.click();
  const appliedRow = page.getByRole('listitem').filter({ hasText: 'Applied ✓' }).filter({ hasText: 'Lead the summary' });
  await expect(appliedRow).toBeVisible({ timeout: 30_000 });
  await expect(revisionLabel).toContainText('revision 2 ·');
  await page.getByRole('button', { name: /^Undo: Lead the summary/ }).click();
  await expect(page.getByRole('button', { name: /^Apply: Lead the summary/ })).toBeVisible({ timeout: 30_000 });
  await expect(appliedRow).toHaveCount(0);
  await expect(revisionLabel).toContainText('revision 3 ·');

  // A needs-input recommendation goes to the assistant with its text in the composer.
  await page.getByRole('button', { name: /^Tell the assistant: Missing job keywords/ }).click();
  const panel = page.getByRole('dialog', { name: 'Profile assistant' });
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Message the assistant')).toHaveValue(/Missing job keywords/);
  await panel.getByRole('button', { name: 'Close assistant' }).click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('Jordan_Rivera_PayCo_Senior_Backend_Engineer.pdf');

  // Status tracking.
  await visibleLabel('Application status').selectOption('applied');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resumes', exact: true }).click();
  await expect(page.getByText('applied', { exact: true }).filter({ visible: true })).toBeVisible();
});
