/**
 * The data disclaimer gate, as a first-time visitor meets it: no stored
 * acknowledgment. Covers the dialog, the checkbox rule, agreeing, declining,
 * direct URLs and navigation, version renewal, keyboard use and the pages
 * that stay readable without acknowledgment.
 */
import { test, expect, type Page } from '@playwright/test';
import { DISCLAIMER_DECLINED_KEY, DISCLAIMER_STORAGE_KEY, DISCLAIMER_VERSION } from '../../src/lib/disclaimer';

test.use({ storageState: { cookies: [], origins: [] } });

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Data disclaimer and terms of acknowledgment' });
const agree = (page: Page) => dialog(page).getByRole('button', { name: 'Agree and continue' });
const stored = (page: Page) => page.evaluate(k => localStorage.getItem(k), DISCLAIMER_STORAGE_KEY);

test('a first visit asks for acknowledgment before showing any figures', async ({ page }) => {
  await page.goto('/dashboard/');
  await expect(dialog(page)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-gate', 'pending');
  await expect(page.locator('#main')).toBeHidden();
  // Links to the terms, the privacy notice, the method and the sources.
  for (const name of ['Full disclaimer', 'Privacy notice', 'Methodology', 'Data sources'])
    await expect(dialog(page).getByRole('link', { name, exact: true })).toBeVisible();
});

test('"Agree and continue" stays disabled until the box is ticked, and the choice is remembered', async ({ page }) => {
  await page.goto('/');
  await expect(agree(page)).toBeDisabled();
  const box = dialog(page).getByRole('checkbox', { name: /I have read and understood this disclaimer/ });
  await box.check();
  await expect(agree(page)).toBeEnabled();
  await box.uncheck();
  await expect(agree(page)).toBeDisabled();
  await box.check();
  await agree(page).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('html')).not.toHaveAttribute('data-gate', /.*/);
  await expect(page.locator('#main')).toBeVisible();
  const rec = JSON.parse((await stored(page))!);
  expect(rec.version).toBe(DISCLAIMER_VERSION);
  expect(Number.isNaN(Date.parse(rec.acceptedAt))).toBe(false);
  expect(Object.keys(rec).sort()).toEqual(['acceptedAt', 'version']);
  // Remembered on internal navigation and on direct visits, in either language.
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'National' }).click();
  await expect(page).toHaveURL(/\/national\/$/);
  await expect(dialog(page)).toBeHidden();
  await page.goto('/fil/regions/ncr/');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#main h1')).toBeVisible();
});

test('declining keeps the figures hidden on every page until the visitor agrees', async ({ page }) => {
  await page.goto('/national/');
  await dialog(page).getByRole('button', { name: 'Decline' }).click();
  await expect(dialog(page)).toBeHidden();
  const notice = page.getByRole('heading', { level: 1, name: 'You declined the data disclaimer' });
  await expect(notice).toBeVisible();
  await expect(notice).toBeFocused();
  await expect(page.locator('#main h1')).toBeHidden();
  expect(await stored(page)).toBeNull();
  expect(await page.evaluate(k => sessionStorage.getItem(k), DISCLAIMER_DECLINED_KEY)).toBe(DISCLAIMER_VERSION);
  // Official sources stay one click away, safely.
  const psa = page.getByRole('link', { name: /^PSA OpenSTAT/ });
  await expect(psa).toHaveAttribute('rel', /noopener/);
  // Direct URL in the same session: still declined.
  await page.goto('/dashboard/');
  await expect(page.getByRole('heading', { level: 1, name: 'You declined the data disclaimer' })).toBeVisible();
  await expect(page.locator('#main svg[role=group]')).toHaveCount(0);
  // The visitor can change their mind.
  await page.getByRole('button', { name: 'Review the disclaimer again' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(agree(page)).toBeDisabled();
  await dialog(page).getByRole('checkbox').check();
  await agree(page).click();
  await expect(page.locator('#main h1')).toBeVisible();
});

test('the pages that explain the terms are readable without acknowledgment', async ({ page }) => {
  for (const path of ['/disclaimer/', '/privacy/', '/methodology/', '/sources/', '/about/', '/accessibility/', '/fil/disclaimer/']) {
    await page.goto(path);
    await expect(page.getByRole('dialog'), path).toBeHidden();
    await expect(page.locator('#main h1'), path).toBeVisible();
  }
  await page.goto('/disclaimer/');
  await expect(page.locator('#main')).toContainText('To the fullest extent permitted by applicable law');
});

test('a material change to the disclaimer asks again', async ({ page, context }) => {
  await context.addInitScript(
    ([key]) => localStorage.setItem(key, JSON.stringify({ version: '2000-01-01', acceptedAt: '2000-01-01T00:00:00.000Z' })),
    [DISCLAIMER_STORAGE_KEY]
  );
  await page.goto('/');
  await expect(dialog(page)).toBeVisible();
});

test('the dialog works by keyboard and cannot be dismissed without a choice', async ({ page }) => {
  await page.goto('/');
  await expect(dialog(page).getByRole('heading', { name: 'Data disclaimer and terms of acknowledgment' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  // Tab moves through the links to the checkbox; Space ticks it; Tab reaches the enabled button.
  const box = dialog(page).getByRole('checkbox');
  for (let i = 0; i < 10 && !(await box.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(box).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(agree(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('#main')).toBeFocused();
});

test('the dialog is in Filipino on Filipino pages', async ({ page }) => {
  await page.goto('/fil/');
  const d = page.getByRole('dialog', { name: 'Paunawa sa datos at pagkilala sa mga tuntunin' });
  await expect(d).toBeVisible();
  await expect(d.getByRole('button', { name: 'Sumang-ayon at magpatuloy' })).toBeDisabled();
  await expect(d.getByRole('button', { name: 'Tumanggi' })).toBeEnabled();
});
