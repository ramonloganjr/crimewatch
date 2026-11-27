/**
 * The dashboard map must work with a keyboard alone: a reader can Tab to a
 * region, press Enter to add it to the comparison, and see it in the
 * highlighted regions every chart uses and in the shareable URL.
 */
import { test, expect } from '@playwright/test';

const REGION = 'svg[role=group] path[role=button]';

test('a map region can be selected with the keyboard', async ({ page }) => {
  await page.goto('/dashboard/');
  await page.locator(REGION).first().waitFor();
  await expect(page).not.toHaveURL(/[?&]c=/);

  // Tab from the top of the page until focus lands on a region.
  let onRegion = false;
  for (let i = 0; i < 80 && !onRegion; i++) {
    await page.keyboard.press('Tab');
    onRegion = await page.evaluate(sel => !!document.activeElement?.matches(sel), REGION);
  }
  expect(onRegion, 'Tab never reached a map region').toBe(true);

  const focused = page.locator(`${REGION}:focus`);
  await expect(focused).toHaveAttribute('aria-pressed', 'false');
  const label = (await focused.getAttribute('aria-label')) ?? '';
  const name = label.split(':')[0]!.trim();
  expect(name, 'region has an accessible name').not.toBe('');

  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/[?&]c=[a-z0-9-]+/);
  await expect(focused).toHaveAttribute('aria-pressed', 'true');
  // The region joins the one selection every chart on the page uses.
  await expect(page.getByRole('list', { name: 'Highlighted regions' })).toContainText(name);
});
