/**
 * Accessibility and fit of every chart view, at every size in
 * playwright.a11y.config.ts: the dashboard with all its sections drawn
 * (they are drawn when scrolled to), each over-time view, and the national
 * treemap zoomed in. pages.spec.ts checks the pages as first loaded.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function drawEverything(page: Page) {
  for (const id of ['change-h', 'compare-h', 'time-h']) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
  }
  await expect(page.locator('[data-reveal=waiting]')).toHaveCount(0);
  await page.waitForTimeout(600); // let entry transitions finish
}

/** Scroll the island in `section` into view until it has hydrated. */
async function hydrateSection(page: Page, section: string) {
  await expect(async () => {
    const done = await page.evaluate(sel => {
      const island = document.querySelector(`${sel} astro-island`);
      if (!island) return false;
      if (!island.hasAttribute('ssr')) return true;
      (island.firstElementChild ?? island.parentElement)?.scrollIntoView({ block: 'start' });
      return false;
    }, section);
    expect(done).toBe(true);
  }).toPass({ timeout: 15_000 });
}

async function check(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
  expect(violations.map(v => ({ rule: v.id, nodes: v.nodes.slice(0, 4).map(n => n.target.join(' ')) }))).toEqual([]);
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(width);
}

for (const [name, url] of [
  ['lines, with regions selected', '/dashboard/?i=poi_index_rate&y=2024&c=ncr,eastern-visayas'],
  ['heatmap', '/dashboard/?i=murder_rate&y=2024&v=heatmap&c=barmm'],
  ['ridgeline', '/dashboard/?i=murder_rate&y=2024&v=ridges&c=ncr'],
  ['a percentage indicator', '/dashboard/?i=all_cse&y=2024&b=2020'],
  ['Filipino', '/fil/dashboard/?i=all_incidents_rate&y=2024&v=heatmap'],
] as const) {
  test(`dashboard (${name}): every view passes WCAG 2.2 AA and fits`, async ({ page }) => {
    await page.goto(url);
    await page.locator('svg[role=group]').first().waitFor();
    await drawEverything(page);
    await check(page);
  });
}

test('national crime mix, zoomed into a group, passes WCAG 2.2 AA and fits', async ({ page }) => {
  await page.goto('/national/');
  const treemap = page.getByRole('group', { name: /Treemap of peace-and-order crimes/ });
  await treemap.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => !document.querySelector('[aria-label^="Treemap"]')?.closest('astro-island')?.hasAttribute('ssr'));
  await treemap.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await check(page);
});

for (const path of ['/', '/fil/']) {
  test(`${path}: every homepage chart, drawn and with its tables open, passes WCAG 2.2 AA and fits`, async ({ page }) => {
    await page.goto(path);
    // Islands hydrate when they scroll into view. The page can shift as the
    // map's data arrives, so scroll to each again until it has hydrated.
    for (const id of ['home-map-h', 'home-trends-h', 'home-mix-h']) await hydrateSection(page, `section[aria-labelledby=${id}]`);
    await expect(page.locator('[data-home-map] svg[role=group] path[role=button]')).toHaveCount(17);
    await page.locator('main details').evaluateAll(els => els.forEach(d => ((d as HTMLDetailsElement).open = true)));
    await page.waitForTimeout(600);
    await check(page);
  });

  test(`${path}: the homepage crime map passes WCAG 2.2 AA and fits`, async ({ page }) => {
    await page.goto(path);
    // The map hydrates when its section scrolls into view.
    await page.locator('section[aria-labelledby=home-map-h]').scrollIntoViewIfNeeded();
    const map = page.locator('[data-home-map]');
    await expect(map.locator('svg[role=group] path[role=button]')).toHaveCount(17);
    await map.locator('path[data-region="1300000000"]').hover();
    await page.waitForTimeout(600);
    await check(page);
  });
}
