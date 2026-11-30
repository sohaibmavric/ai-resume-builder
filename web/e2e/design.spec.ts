import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FIXTURES = join(__dirname, '..', '..', 'backend', 'test', 'fixtures');
const PASSWORD = 'correct-horse-battery';

test('customize design with live preview and save it', async ({ page }) => {
  test.setTimeout(120_000);
  const visibleLabel = (name: string, exact = false) => page.getByLabel(name, { exact }).filter({ visible: true });

  await page.goto('/register');
  await visibleLabel('Email').fill(`design.${Date.now()}@example.com`);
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
  await visibleLabel('Job description').fill(readFileSync(join(FIXTURES, 'jds', 'backend-engineer.txt'), 'utf8'));
  await page.getByRole('button', { name: 'Analyze job' }).click();
  await expect(page.getByRole('button', { name: 'Generate tailored resume' })).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Generate tailored resume' }).click();
  await expect(page).toHaveURL(/\/resumes\/[0-9a-f-]+$/, { timeout: 60_000 });

  await page.getByRole('tab', { name: 'Design' }).click();
  const preview = page.getByTitle('Live design preview');
  await expect(preview).toHaveAttribute('srcdoc', /Jordan Rivera/, { timeout: 30_000 });
  await expect(preview).toHaveAttribute('sandbox', '');

  // Designed template: warning shown.
  await page.getByText('Colored header and sidebar').filter({ visible: true }).click();
  await expect(page.getByText(/designed template uses two columns/)).toBeVisible();
  await expect(preview).toHaveAttribute('srcdoc', /r-columns/, { timeout: 10_000 });

  // Theme + font size are reflected in the live preview.
  await page.getByTitle('Emerald').click();
  await page.getByLabel('Font size').fill('11.5');
  await expect(preview).toHaveAttribute('srcdoc', /--accent:#047857/, { timeout: 10_000 });
  await expect(preview).toHaveAttribute('srcdoc', /--fs:11\.5pt/, { timeout: 10_000 });

  // Reorder sections, then save.
  await page.getByRole('button', { name: 'Move Skills up' }).click();
  await page.getByRole('button', { name: 'Save design' }).click();
  await expect(page.getByText('Design saved. The PDF now uses it.')).toBeVisible();
  await expect(page.getByText(/· revision 2 ·/)).toBeVisible();

  // Back to an ATS-safe template: warning disappears.
  await page.getByText('Monochrome and airy').filter({ visible: true }).click();
  await expect(page.getByText(/designed template uses two columns/)).toHaveCount(0);
});
