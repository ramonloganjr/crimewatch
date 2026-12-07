/**
 * Automated accessibility and layout checks on the built site, run at a
 * desktop and a mobile size (see playwright.a11y.config.ts).
 *
 * axe-core catches roughly a third of WCAG failures; it does not replace the
 * keyboard, screen-reader and zoom checks in the release checklist
 * (docs/BLUEPRINT.md §14).
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

interface PageCase {
  path: string;
  /** Selector that appears once the page's interactive content has loaded. */
  ready?: string;
}

const PAGES: PageCase[] = [
  { path: '/' },
  { path: '/dashboard/', ready: 'svg[role=group]' },
  { path: '/national/' },
  { path: '/cybercrime/' },
  { path: '/regions/' },
  { path: '/regions/ncr/' },
  { path: '/places/' },
  { path: '/places/bangued-abra/' },
  { path: '/data/' },
  { path: '/methodology/' },
  { path: '/classification/' },
  { path: '/about/' },
  { path: '/latest/' },
  { path: '/developers/' },
  // Filipino twins share the templates, but their text is longer: check
  // that it wraps and that the language attributes add no barriers.
  { path: '/fil/' },
  { path: '/fil/dashboard/', ready: 'svg[role=group]' },
  { path: '/fil/latest/' },
  { path: '/fil/cybercrime/' },
  { path: '/fil/methodology/' },
  { path: '/fil/data/' },
  { path: '/fil/developers/' },
];

async function open(page: Page, { path, ready }: PageCase) {
  const res = await page.goto(path);
  expect(res?.status(), `${path} should load`).toBe(200);
  if (ready) await page.locator(ready).first().waitFor();
  // Islands that hydrate on load or when idle must finish before we audit
  // the DOM; islands that hydrate when visible render the same markup on
  // the server, so their static HTML is what is checked.
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr][client="load"], astro-island[ssr][client="idle"]'));
  await page.evaluate(() => document.fonts.ready);
}

for (const pc of PAGES) {
  test.describe(pc.path, () => {
    test.beforeEach(async ({ page }) => {
      await open(page, pc);
    });

    test('has no WCAG 2.2 A or AA violations (axe)', async ({ page }) => {
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
      const summary = violations.map(v => ({
        rule: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 5).map(n => n.target.join(' ')),
        more: Math.max(0, v.nodes.length - 5),
      }));
      expect(summary).toEqual([]);
    });

    test('does not scroll horizontally', async ({ page }) => {
      // Compare with the configured viewport, not window.innerWidth: phone
      // emulation zooms out to fit wide content, which hides the overflow.
      const width = page.viewportSize()!.width;
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, 'page content is wider than the viewport').toBeLessThanOrEqual(width);
    });

    test('has exactly one h1', async ({ page }) => {
      await expect(page.locator('h1')).toHaveCount(1);
    });
  });
}
