import { expect, test, type Page } from '@playwright/test';

const PASSWORD = 'correct-horse-battery';

async function registerFresh(page: Page) {
  const email = `settings.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).filter({ visible: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').filter({ visible: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return email;
}

test('change password, export data, delete account', async ({ page }) => {
  const email = await registerFresh(page);
  await page.getByRole('link', { name: 'Settings' }).click();

  await page.getByLabel('Current password').filter({ visible: true }).fill(PASSWORD);
  await page.getByLabel('New password', { exact: true }).filter({ visible: true }).fill('a-brand-new-passphrase');
  await page.getByLabel('Confirm new password').filter({ visible: true }).fill('a-brand-new-passphrase');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed. Other devices have been signed out.')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data (JSON)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^resumeforge-export-\d{4}-\d{2}-\d{2}\.json$/);

  await page.getByRole('button', { name: 'Delete account…' }).click();
  await page.getByLabel('Confirm with your password').filter({ visible: true }).fill('a-brand-new-passphrase');
  await page.getByRole('button', { name: 'Permanently delete' }).click();
  await expect(page).toHaveURL(/\/login\?deleted=1$/);
  await expect(page.getByText('Your account and all its data were permanently deleted.')).toBeVisible();

  await page.getByLabel('Email').filter({ visible: true }).fill(email);
  await page.getByLabel('Password').filter({ visible: true }).fill('a-brand-new-passphrase');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Invalid email or password')).toBeVisible();
});
