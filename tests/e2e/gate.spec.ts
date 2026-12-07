/**
 * The consent gate, as a first-time visitor meets it (no stored
 * acknowledgment). Every page, in both languages, shows nothing but the data
 * disclaimer until it is acknowledged; declining opens a blank page; and the
 * gate holds on direct URLs, refresh, history, other tabs, a forced close
 * and with JavaScript turned off.
 */
import { test, expect, type Page } from '@playwright/test';
import { DISCLAIMER_STORAGE_KEY, DISCLAIMER_VERSION } from '../../src/lib/disclaimer';

test.use({ storageState: { cookies: [], origins: [] } });

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Data disclaimer and terms of acknowledgment' });
const agree = (page: Page) => dialog(page).getByRole('button', { name: 'Agree and continue' });
const stored = (page: Page) => page.evaluate(k => localStorage.getItem(k) ?? sessionStorage.getItem(k), DISCLAIMER_STORAGE_KEY);

/** Nothing of the site is visible or exposed: only the gate. */
async function expectLocked(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('data-gate', 'pending');
  await expect(dialog(page).or(page.getByRole('dialog'))).toBeVisible();
  for (const sel of ['#main', 'header', 'footer', 'a[href="#main"]']) await expect(page.locator(sel).first(), sel).toBeHidden();
  // Also hidden from reader and unstyled views, not only by the stylesheet.
  await expect(page.locator('#main')).toHaveAttribute('hidden', '');
  const shown = await page.evaluate(() =>
    [...document.body.children].filter(el => !el.classList.contains('cw-gate-keep') && el.tagName !== 'SCRIPT' && getComputedStyle(el).display !== 'none').map(el => el.tagName)
  );
  expect(shown).toEqual([]);
}

async function accept(page: Page) {
  await dialog(page).getByRole('checkbox').check();
  await agree(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-gate', 'granted');
}

test('every page, in both languages, shows only the disclaimer until it is acknowledged', async ({ page }) => {
  const paths = [
    '/',
    '/dashboard/',
    '/national/',
    '/cybercrime/',
    '/latest/',
    '/regions/ncr/',
    '/places/bangued-abra/',
    '/data/',
    '/disclaimer/',
    '/privacy/',
    '/methodology/',
    '/sources/',
    '/about/',
    '/accessibility/',
    '/classification/',
    '/offline/',
    '/fil/',
    '/fil/disclaimer/',
    '/fil/dashboard/?i=murder_rate&y=2024',
    '/no-such-page/',
  ];
  for (const path of paths) {
    await page.goto(path);
    await expectLocked(page);
  }
});

test('the dashboard loads no data before the disclaimer is acknowledged', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', r => requests.push(new URL(r.url()).pathname));
  await page.goto('/dashboard/');
  await expectLocked(page);
  await page.waitForTimeout(800);
  expect(requests.filter(p => p.startsWith('/data/') || p.startsWith('/geo/'))).toEqual([]);
  await accept(page);
  await expect(page.locator('svg[role=group] path[role=button]').first()).toBeVisible();
  expect(requests).toContain('/data/v1/dashboard.json');
});

test('the full disclaimer can be read in the dialog before agreeing', async ({ page }) => {
  await page.goto('/');
  const full = dialog(page).locator('details');
  await full.getByText('Read the full disclaimer').click();
  await expect(full).toContainText('To the fullest extent permitted by applicable law');
  await expect(full).toContainText('Changes to this disclaimer');
  // No link inside the terms leads back to another (gated) page.
  await expect(full.locator('a')).toHaveCount(0);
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
  await expect(page.locator('#main')).toBeVisible();
  await expect(page.locator('#main')).not.toHaveAttribute('hidden', '');
  const rec = JSON.parse((await stored(page))!);
  expect(rec.version).toBe(DISCLAIMER_VERSION);
  expect(Number.isNaN(Date.parse(rec.acceptedAt))).toBe(false);
  expect(Object.keys(rec).sort()).toEqual(['acceptedAt', 'version']);
  // Remembered on navigation, refresh and direct visits, in either language.
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'National' }).click();
  await expect(page).toHaveURL(/\/national\/$/);
  await expect(dialog(page)).toBeHidden();
  await page.reload();
  await expect(page.locator('#main h1')).toBeVisible();
  await page.goto('/fil/regions/ncr/');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#main h1')).toBeVisible();
});

test('declining opens a blank page and stores nothing', async ({ page }) => {
  await page.goto('/national/');
  await Promise.all([page.waitForURL('about:blank'), dialog(page).getByRole('button', { name: 'Decline' }).click()]);
  expect(page.url()).toBe('about:blank');
  expect(await page.evaluate(() => document.body?.innerText ?? '')).toBe('');
  expect(await page.evaluate(() => document.querySelectorAll('body *').length)).toBe(0);
  // Coming back by URL or refresh asks again, and nothing was saved.
  await page.goto('/national/');
  await expectLocked(page);
  expect(await stored(page)).toBeNull();
  await page.reload();
  await expectLocked(page);
});

test('the gate cannot be dismissed without a choice, even if the dialog is closed by force', async ({ page }) => {
  await page.goto('/dashboard/');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expectLocked(page);
  await page.evaluate(() => (document.getElementById('cw-gate') as HTMLDialogElement).close());
  await expect(dialog(page)).toBeVisible();
  await expectLocked(page);
});

test('going back in history to a page shown before the acknowledgment was withdrawn asks again', async ({ page }) => {
  await page.goto('/');
  await accept(page);
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'National' }).click();
  await expect(page).toHaveURL(/\/national\/$/);
  await page.evaluate(k => localStorage.removeItem(k), DISCLAIMER_STORAGE_KEY);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expectLocked(page);
  await page.goForward();
  await expectLocked(page);
});

test('agreeing or withdrawing in another tab applies to every open tab', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await a.goto('/');
  await b.goto('/data/');
  await expectLocked(b);
  await accept(a);
  await expect(b.locator('html')).toHaveAttribute('data-gate', 'granted');
  await expect(b.locator('#main h1')).toBeVisible();
  await a.evaluate(k => localStorage.removeItem(k), DISCLAIMER_STORAGE_KEY);
  await expectLocked(b);
});

test('without JavaScript, the site shows only a notice', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const path of ['/', '/dashboard/', '/disclaimer/', '/fil/']) {
    await page.goto(path);
    await expect(page.locator('#main')).toBeHidden();
    await expect(page.locator('footer')).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(path.startsWith('/fil/') ? 'Kailangan ng JavaScript para magpatuloy' : 'JavaScript is needed to continue');
  }
  await context.close();
});

test('an acknowledgment of an earlier version, or a malformed one, asks again', async ({ page, context }) => {
  await context.addInitScript(
    ([key]) => localStorage.setItem(key, JSON.stringify({ version: '2000-01-01', acceptedAt: '2000-01-01T00:00:00.000Z' })),
    [DISCLAIMER_STORAGE_KEY]
  );
  await page.goto('/');
  await expectLocked(page);
  await page.evaluate(([key, version]) => localStorage.setItem(key!, JSON.stringify({ version })), [DISCLAIMER_STORAGE_KEY, DISCLAIMER_VERSION]);
  await page.goto('/about/');
  await expect(page.locator('html')).toHaveAttribute('data-gate', 'pending');
});

test('the dialog works by keyboard alone', async ({ page }) => {
  await page.goto('/');
  await expect(dialog(page).getByRole('heading', { name: 'Data disclaimer and terms of acknowledgment' })).toBeFocused();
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
  await expect(d).toContainText('blangkong pahina');
});
