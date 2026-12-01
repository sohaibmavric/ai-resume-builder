import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FIXTURES = join(__dirname, '..', '..', 'backend', 'test', 'fixtures');
const PASSWORD = 'correct-horse-battery';

test('rename, revise, compare revisions, duplicate, track status', async ({ page }) => {
  test.setTimeout(120_000);
  const visibleLabel = (name: string, exact = false) => page.getByLabel(name, { exact }).filter({ visible: true });

  await page.goto('/register');
  await visibleLabel('Email').fill(`versions.${Date.now()}@example.com`);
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
  await visibleLabel('Company').fill('Globex');
  await visibleLabel('Job description').fill(readFileSync(join(FIXTURES, 'jds', 'backend-engineer.txt'), 'utf8'));
  await page.getByRole('button', { name: 'Analyze job' }).click();
  await expect(page.getByRole('button', { name: 'Generate tailored resume' })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Generate tailored resume' }).click();
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]+$/, { timeout: 60_000 });

  // Rename.
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Resume name').fill('Globex – v1');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Globex – v1/ })).toBeVisible();

  // Create revision 2 with an edit.
  await page.getByRole('button', { name: 'Edit bullet 1 at Acme Cloud' }).click();
  await page.getByLabel('Edit bullet 1 at Acme Cloud').fill('Reduced API p95 latency by 40% with Redis');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/· revision 2 ·/)).toBeVisible();

  // History → compare #1 and #2.
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByLabel('Select revision 1').check();
  await page.getByLabel('Select revision 2').check();
  await page.getByRole('button', { name: 'Compare selected' }).click();
  await expect(page).toHaveURL(/\/resumes\/compare\?a=.+&b=.+/);
  await expect(page.getByRole('heading', { name: 'Compare revisions' })).toBeVisible();
  await expect(page.getByText('Reduced API p95 latency by 40% with Redis')).toBeVisible();
  await page.getByRole('link', { name: '← Back to resume' }).click();

  // Duplicate → independent copy.
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('heading', { name: /Globex – v1 \(copy\)/ })).toBeVisible({ timeout: 30_000 });

  // Status tracking + list filter.
  // Next keeps the previous route (the original resume) mounted but display:none, so match the visible control only.
  await visibleLabel('Application status').selectOption('interviewing');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resumes', exact: true }).click();
  await page.getByLabel('Filter by status').selectOption('interviewing');
  await expect(page.getByText('Globex – v1 (copy)')).toBeVisible();
  await expect(page.getByText('Globex – v1', { exact: true })).toHaveCount(0);
  await page.getByLabel('Filter by status').selectOption('');
  await page.getByLabel('Search resumes').fill('globex');
  await expect(page.getByRole('link', { name: /Globex – v1/ })).toHaveCount(2);
});
