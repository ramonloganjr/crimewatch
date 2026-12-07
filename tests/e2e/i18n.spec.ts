/**
 * The Filipino edition on the built site: every /fil/ page renders in
 * Filipino (declared fil-PH, no English-fallback notice), is indexable with
 * hreflang alternates, the language toggle moves between the two versions
 * of the same page (keyboard too), and the numbers are identical in both.
 */
import { test, expect } from '@playwright/test';
import filJson from '../../src/i18n/fil.json' with { type: 'json' };

const fil = (filJson as { strings: Record<string, { en: string; fil: string; status: string }> }).strings;
const F = (key: string) => fil[key]!.fil;

const FIL_PAGES = ['/fil/', '/fil/dashboard/', '/fil/national/', '/fil/cybercrime/', '/fil/latest/', '/fil/regions/', '/fil/regions/ncr/', '/fil/places/', '/fil/places/iloilo-city/', '/fil/data/', '/fil/sources/', '/fil/methodology/', '/fil/classification/', '/fil/about/', '/fil/privacy/', '/fil/accessibility/'];

for (const path of FIL_PAGES) {
  test(`${path} renders in Filipino with one h1 and alternates`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fil-PH');
    await expect(page.locator('h1')).toHaveCount(1);
    // No "still in English" notice: every string on the page is translated.
    await expect(page.getByText(F('i18n.partial.tag'), { exact: true })).toHaveCount(0);
    await expect(page.getByText(F('i18n.untranslated.tag'), { exact: true })).toHaveCount(0);
    await expect(page.locator('link[rel="alternate"][hreflang="en-PH"]')).toHaveAttribute('href', new RegExp(`${path.replace('/fil/', '/')}$`));
    await expect(page.locator('link[rel="alternate"][hreflang="fil-PH"]')).toHaveAttribute('href', new RegExp(`${path}$`));
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og-fil\.png$/);
    expect(errors).toEqual([]);
  });
}

test('the header carries the official disclaimer in each language', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('header').getByText(/^CrimeWatch by BetterGov\.PH is an independent, open-source civic project\./)).toBeVisible();
  await page.goto('/fil/');
  await expect(page.locator('header').getByText(F('phase.disclaimer'))).toBeVisible();
});

test('the toggle switches between the same page in both languages, by keyboard', async ({ page }) => {
  await page.goto('/regions/ncr/');
  const toFil = page.getByRole('navigation', { name: 'Language' }).getByRole('link', { name: 'Filipino' });
  await toFil.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/fil\/regions\/ncr\/$/);
  // Until the stylesheet applies, the phone-size toggle is visible too.
  await page.waitForLoadState('load');
  const toEn = page.getByRole('navigation', { name: F('lang.toggleLabel') }).getByRole('link', { name: 'English' });
  await toEn.click();
  await expect(page).toHaveURL(/\/regions\/ncr\/$/);
});

test('switching language keeps the dashboard view in the address', async ({ page }) => {
  await page.goto('/dashboard/?i=murder_rate&y=2023');
  await page.getByRole('navigation', { name: 'Language' }).getByRole('link', { name: 'Filipino' }).click();
  await expect(page).toHaveURL(/\/fil\/dashboard\/\?i=murder_rate&y=2023$/);
});

test('navigation is in Filipino and links stay in Filipino; downloads do not move', async ({ page }) => {
  await page.goto('/fil/');
  const primary = page.getByRole('navigation', { name: F('masthead.primaryNav') });
  for (const key of ['nav.home', 'nav.dashboard', 'nav.national', 'nav.regions', 'nav.places', 'nav.methodology'])
    await expect(primary.getByRole('link', { name: F(key), exact: true })).toBeVisible();
  for (const href of await primary.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')))) expect(href).toMatch(/^\/fil\//);
  await page.goto('/fil/data/');
  await expect(page.locator('a[href="/data/v1/observations.csv"]')).toHaveCount(1);
});

test('the dashboard shows the same figures in both languages', async ({ page }) => {
  const cells = async (path: string) => {
    await page.goto(path);
    const table = page.locator('table').filter({ has: page.locator('tbody tr') }).first();
    await table.scrollIntoViewIfNeeded();
    await expect(table.locator('tbody tr').first()).toBeVisible();
    return table.locator('tbody td.tabular-nums, tbody td[class*="tabular"]').allInnerTexts();
  };
  const en = await cells('/dashboard/?i=poi_index_rate&y=2024');
  const fi = await cells('/fil/dashboard/?i=poi_index_rate&y=2024');
  expect(en.length).toBeGreaterThan(10);
  expect(fi).toEqual(en);
});

test('Filipino interactive text comes from the client catalogue', async ({ page }) => {
  await page.goto('/fil/dashboard/');
  await expect(page.getByRole('button', { name: F('dash.copyLink') })).toBeVisible();
  await expect(page.getByText(F('dash.mapHeading'), { exact: true })).toBeVisible();
});
