/**
 * Accessibility of the data disclaimer as a first-time visitor sees it: the
 * open dialog and, after declining, the notice that replaces the content.
 * Runs at every size in playwright.a11y.config.ts.
 */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
test.use({ storageState: { cookies: [], origins: [] } });

const violations = async (page: import('@playwright/test').Page) =>
  (await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()).violations.map(v => ({ rule: v.id, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 3) }));

for (const path of ['/', '/fil/']) {
  test(`${path}: the disclaimer dialog has no WCAG 2.2 A or AA violations and fits the screen`, async ({ page }) => {
    await page.goto(path);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await violations(page)).toEqual([]);
    const width = page.viewportSize()!.width;
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    // Long text scrolls inside the dialog; the agree button is reachable.
    const agree = dialog.getByRole('button').first();
    await agree.scrollIntoViewIfNeeded();
    await expect(agree).toBeInViewport();
  });
}

test('the declined notice has no WCAG 2.2 A or AA violations', async ({ page }) => {
  await page.goto('/dashboard/');
  await page.getByRole('dialog').getByRole('button', { name: 'Decline' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
