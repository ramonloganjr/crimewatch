/**
 * Each chart, photographed at desktop, tablet and phone width with motion
 * off. A change in layout, colour, labels or data shows up as a difference
 * from the saved image. See playwright.visual.config.ts.
 */
import { test, expect, type Page } from '@playwright/test';

async function dashboard(page: Page, query: string) {
  await page.goto(`/dashboard/?${query}`);
  await page.locator('svg[role=group]').first().waitFor();
  for (const id of ['change-h', 'compare-h', 'time-h']) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
  }
  await expect(page.locator('[data-reveal=waiting]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
}

const shot = (page: Page, selector: string, name: string) => expect(page.locator(selector).first()).toHaveScreenshot(`${name}.png`);

test('dashboard: map, change, spread, bubble and lines', async ({ page }) => {
  await dashboard(page, 'i=poi_index_rate&y=2024&c=ncr,eastern-visayas');
  await shot(page, 'section[aria-labelledby=map-h]', 'dashboard-map');
  await shot(page, 'figure[data-chart=chart-change]', 'dashboard-change');
  await shot(page, 'figure[data-chart=chart-distribution]', 'dashboard-distribution');
  await shot(page, 'figure[data-chart=chart-bubble]', 'dashboard-bubble');
});

test('dashboard: heatmap and ridgeline', async ({ page }) => {
  await dashboard(page, 'i=murder_rate&y=2024&v=heatmap&c=barmm');
  await shot(page, 'figure[data-chart=chart-heatmap]', 'dashboard-heatmap');
  await dashboard(page, 'i=murder_rate&y=2024&v=ridges&c=barmm');
  await shot(page, 'figure[data-chart=chart-ridges]', 'dashboard-ridgeline');
});

test('national: treemap and stacked area', async ({ page }) => {
  await page.goto('/national/');
  const tm = page.locator('figure[data-chart=crime-mix-treemap]');
  await tm.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => !document.querySelector('[data-chart=crime-mix-treemap]')?.closest('astro-island')?.hasAttribute('ssr'));
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await shot(page, 'figure[data-chart=crime-mix-treemap]', 'national-treemap');
  await shot(page, 'figure[data-chart=crime-mix-stack]', 'national-stacked-area');
});

test('latest: monthly calendar', async ({ page }) => {
  await page.goto('/latest/');
  await page.evaluate(() => document.fonts.ready);
  await shot(page, 'figure:has(#cal-title)', 'latest-calendar');
});

test('region: comparison with other regions', async ({ page }) => {
  await page.goto('/regions/central-visayas/');
  await page.evaluate(() => document.fonts.ready);
  await shot(page, '[data-standing="poi_index_rate"]', 'region-standing');
});

test('home: crime map', async ({ page }) => {
  await page.goto('/');
  await page.locator('section[aria-labelledby=home-map-h]').scrollIntoViewIfNeeded();
  const map = page.locator('[data-home-map]');
  await expect(map.locator('svg[role=group] path[role=button]')).toHaveCount(17);
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  await shot(page, 'section[aria-labelledby=home-map-h]', 'home-crime-map');
});
