/**
 * Accessibility of the consent gate as a first-time visitor sees it: the
 * open dialog, with the full disclaimer collapsed and expanded, at every
 * size in playwright.a11y.config.ts.
 */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
test.use({ storageState: { cookies: [], origins: [] } });

const violations = async (page: import('@playwright/test').Page) =>
  (await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze()).violations.map(v => ({ rule: v.id, nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 3) }));

for (const path of ['/', '/fil/', '/dashboard/', '/disclaimer/']) {
  test(`${path}: the consent dialog has no WCAG 2.2 A or AA violations and fits the screen`, async ({ page }) => {
    await page.goto(path);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await violations(page)).toEqual([]);
    const width = page.viewportSize()!.width;
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    // Long text scrolls inside the dialog; the agree button is reachable.
    const agree = dialog.getByRole('button').first();
    await agree.scrollIntoViewIfNeeded();
    await expect(agree).toBeInViewport();
  });
}

test('the full disclaimer, expanded inside the dialog, has no violations', async ({ page }) => {
  await page.goto('/');
  const details = page.getByRole('dialog').locator('details');
  await details.locator('summary').click();
  await expect(details).toHaveAttribute('open', '');
  expect(await violations(page)).toEqual([]);
});
