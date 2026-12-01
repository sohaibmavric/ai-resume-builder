import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FIXTURE = join(__dirname, '..', '..', 'backend', 'test', 'fixtures', 'resumes', 'sample-swe.pdf');
const PASSWORD = 'correct-horse-battery';

test('import a resume, review the draft, and edit the profile', async ({ page }) => {
  const email = `import.${Date.now()}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).filter({ visible: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').filter({ visible: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Profile', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Master profile' })).toBeVisible();
  await page.getByLabel('Resume file').filter({ visible: true }).setInputFiles(FIXTURE);

  // Review page: draft appears after the parse job finishes.
  await expect(page).toHaveURL(/\/profile\/import\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Review import' })).toBeVisible();
  await expect(page.getByLabel('Full name', { exact: true }).filter({ visible: true })).toHaveValue('Jordan Rivera', { timeout: 30_000 });
  await expect(page.getByLabel('Job title').filter({ visible: true }).first()).toHaveValue('Senior Backend Engineer');

  // Edit a field before importing, and skip one skill.
  await page.getByLabel('Headline', { exact: true }).filter({ visible: true }).fill('Staff Backend Engineer');
  await page.getByLabel('Action for Terraform').filter({ visible: true }).selectOption('skip');
  await page.getByRole('button', { name: /^Import \d+ items into my profile$/ }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText('Senior Backend Engineer · Acme Cloud').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Cut API p95 latency by 40%', { exact: false }).filter({ visible: true })).toBeVisible();
  await expect(page.getByLabel('Headline', { exact: true }).filter({ visible: true })).toHaveValue('Staff Backend Engineer');
  const skills = page.getByRole('region', { name: /^Skills/ }).filter({ visible: true });
  await expect(skills.getByText('Kubernetes', { exact: true })).toBeVisible();
  await expect(skills.getByText('Terraform', { exact: true })).toHaveCount(0);

  // Manual entry still works next to the import.
  await skills.getByRole('button', { name: 'Add skill' }).click();
  await skills.getByLabel(/^Skill/).fill('GraphQL');
  await skills.getByRole('button', { name: 'Add skill' }).last().click();
  await expect(skills.getByText('GraphQL', { exact: true })).toBeVisible();
});
