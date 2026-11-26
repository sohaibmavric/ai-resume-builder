import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FIXTURES = join(__dirname, '..', '..', 'backend', 'test', 'fixtures');
const JD = readFileSync(join(FIXTURES, 'jds', 'backend-engineer.txt'), 'utf8');
const PASSWORD = 'correct-horse-battery';

test('review a tailored resume: edit, restore, lock, regenerate keeps locked text', async ({ page }) => {
  test.setTimeout(120_000);
  const visibleLabel = (name: string, exact = false) => page.getByLabel(name, { exact }).filter({ visible: true });

  await page.goto('/register');
  await visibleLabel('Email').fill(`review.${Date.now()}@example.com`);
  await visibleLabel('Password', true).fill(PASSWORD);
  await visibleLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto('/profile');
  await visibleLabel('Resume file').setInputFiles(join(FIXTURES, 'resumes', 'sample-swe.pdf'));
  await expect(visibleLabel('Full name', true)).toHaveValue('Jordan Rivera', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Import \d+ items into my profile$/ }).click();
  await expect(page).toHaveURL(/\/profile$/);

  await page.goto('/jobs');
  await visibleLabel('Company').fill('PayCo');
  await visibleLabel('Job description').fill(JD);
  await page.getByRole('button', { name: 'Analyze job' }).click();
  await expect(page.getByRole('button', { name: 'Generate tailored resume' })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Generate tailored resume' }).click();
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]+$/, { timeout: 60_000 });
  await expect(page.getByRole('tab', { name: 'Review changes' })).toHaveAttribute('aria-selected', 'true');

  // Edit the first Acme bullet.
  await page.getByRole('button', { name: 'Edit bullet 1 at Acme Cloud' }).click();
  await page.getByLabel('Edit bullet 1 at Acme Cloud').fill('Reduced API p95 latency by 40% with Redis caching on hot read paths');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Edited by you').first()).toBeVisible();
  await expect(page.getByText('Reduced API p95 latency by 40% with Redis caching on hot read paths')).toBeVisible();

  // Restore the original, then edit again and lock it.
  await page.getByRole('button', { name: 'Use original for bullet 1 at Acme Cloud' }).click();
  await expect(page.getByText('Reduced API p95 latency by 40% with Redis caching on hot read paths')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit bullet 1 at Acme Cloud' }).click();
  await page.getByLabel('Edit bullet 1 at Acme Cloud').fill('Reduced API p95 latency by 40% using Redis caching');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Lock bullet 1 at Acme Cloud' }).click();
  await expect(page.getByText('Locked', { exact: true }).first()).toBeVisible();

  // A claim the profile does not support is allowed but flagged.
  await page.getByRole('button', { name: 'Edit bullet 2 at Acme Cloud' }).click();
  await page.getByLabel('Edit bullet 2 at Acme Cloud').fill('Led migration of 40 services to Kubernetes with Terraform');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Not in your profile')).toBeVisible();

  // Regenerate the section: the locked bullet survives unchanged.
  await page.getByRole('button', { name: 'Regenerate' }).last().click();
  await expect(page.getByRole('button', { name: 'Regenerating…' })).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText('Reduced API p95 latency by 40% using Redis caching')).toBeVisible();
  await expect(page.getByText('Led migration of 40 services to Kubernetes with Terraform')).toHaveCount(0);

  // Lock the whole section: regeneration is disabled.
  await page.getByLabel('Lock section').check();
  await expect(page.getByRole('button', { name: 'Regenerate' }).last()).toBeDisabled();
});
