/**
 * Smoke tests on the built site: no page throws a script error or renders
 * blank, the interactive parts hydrate, and when their data cannot be
 * loaded they say so and offer a way forward instead of failing silently.
 */
import { test, expect, type Page } from '@playwright/test';

const PAGES = [
  '/',
  '/dashboard/',
  '/national/',
  '/cybercrime/',
  '/latest/',
  '/regions/',
  '/regions/ncr/',
  '/regions/barmm/',
  '/places/',
  '/places/iloilo-city/',
  '/data/',
  '/developers/',
  '/sources/',
  '/methodology/',
  '/classification/',
  '/accessibility/',
  '/privacy/',
  '/about/',
  '/offline/',
];

/** Collect uncaught errors and console errors while a page is used. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

async function scrollThrough(page: Page) {
  // Islands that hydrate when visible only run once scrolled into view:
  // bring each one that has not hydrated yet into view until none are left.
  await page.waitForFunction(
    () => {
      const next = document.querySelector('astro-island[ssr]');
      if (!next) return true;
      // <astro-island> is display: contents and has no box of its own.
      (next.firstElementChild ?? next).scrollIntoView({ block: 'center' });
      return false;
    },
    undefined,
    { timeout: 20_000, polling: 250 }
  );
}

for (const path of PAGES) {
  test(`${path} renders without script errors`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1')).toBeVisible();
    const text = (await page.locator('main').innerText()).trim();
    expect(text.length, 'main content is not blank').toBeGreaterThan(200);
    await scrollThrough(page);
    expect(await page.locator('[role=alert]').count(), 'no island fell back to its error message').toBe(0);
    expect(errors).toEqual([]);
  });
}

test('an unknown address shows the 404 page with search', async ({ page }) => {
  const res = await page.goto('/no-such-page/');
  expect(res?.status()).toBe(404);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.getByRole('combobox')).toBeVisible();
});

test.describe('dashboard', () => {
  test('loads the map and the regional table', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/dashboard/');
    await expect(page.locator('svg[role=group] path[role=button]')).toHaveCount(17);
    await expect(page.locator('#dash-indicator')).toBeVisible();
    await expect(page).toHaveURL(/[?&]i=poi_index_rate/);
    expect(errors).toEqual([]);
  });

  test('says which year it shows when a shared link asks for a year with no regional figures', async ({ page }) => {
    await page.goto('/dashboard/?i=poi_index_rate&y=2019');
    await expect(page.getByRole('status').filter({ hasText: 'No regional figures are published for 2019' })).toBeVisible();
    await expect(page).toHaveURL(/[?&]y=2024/);
  });

  test('shows an error with a retry and other pages when the data fails, then recovers', async ({ page }) => {
    let fail = true;
    await page.route('**/data/v1/dashboard.json', route => (fail ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue()));
    page.on('console', () => {}); // the failure is logged on purpose
    await page.goto('/dashboard/');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('could not be loaded');
    await expect(alert.getByRole('link', { name: 'National' })).toHaveAttribute('href', '/national/');
    fail = false;
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('svg[role=group] path[role=button]')).toHaveCount(17);
  });

  test('shows a placeholder, not a blank area, while the data loads', async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    await page.route('**/data/v1/dashboard.json', async route => {
      await gate;
      await route.continue();
    });
    await page.goto('/dashboard/');
    await expect(page.locator('[role=status][aria-busy=true]')).toBeAttached();
    const box = await page.locator('[role=status][aria-busy=true]').boundingBox();
    expect(box!.height).toBeGreaterThan(400);
    release();
    await expect(page.locator('svg[role=group] path[role=button]')).toHaveCount(17);
  });
});

test.describe('place search', () => {
  test('finds places and opens one', async ({ page }) => {
    await page.goto('/places/');
    const box = page.getByRole('combobox');
    await box.fill('Iloilo');
    const option = page.getByRole('option').filter({ hasText: 'Iloilo' }).first();
    await expect(option).toBeVisible();
    await box.press('Enter');
    await expect(page).toHaveURL(/\/(places|regions)\/[a-z0-9-]+\/$/);
  });

  test('works from the address bar (?q=), as the form does without JavaScript', async ({ page }) => {
    await page.goto('/places/?q=Bangued');
    await expect(page.getByRole('option').filter({ hasText: 'Bangued' }).first()).toBeVisible();
    const form = page.locator('form[role=search]').filter({ has: page.getByRole('combobox') });
    await expect(form).toHaveAttribute('action', '/places/');
    await expect(page.getByRole('combobox')).toHaveAttribute('name', 'q');
  });

  test('says search is unavailable when the place list cannot load', async ({ page }) => {
    await page.route('**/data/v1/places-index.json', route => route.fulfill({ status: 500, body: '' }));
    page.on('console', () => {});
    await page.goto('/places/');
    await page.getByRole('combobox').fill('Bangued');
    await expect(page.getByRole('alert')).toContainText('could not be loaded');
    await expect(page.getByRole('alert').getByRole('link')).toHaveAttribute('href', '/places/#browse');
    await expect(page.getByText('No region, province, city or municipality matches')).toHaveCount(0);
  });
});

test('charts show their data table', async ({ page }) => {
  await page.goto('/national/');
  const chart = page.locator('figure').filter({ has: page.locator('svg[role=img]') }).first();
  await chart.scrollIntoViewIfNeeded();
  await chart.getByText('Show as a table').click();
  await expect(chart.locator('table tbody tr').first()).toBeVisible();
});

test.describe('footer and long-form layout', () => {
  test('the BetterGov.PH mark links to bettergov.ph, keeps its proportions and is keyboard reachable', async ({ page }) => {
    await page.goto('/');
    const link = page.locator('footer').getByRole('link', { name: 'A project of BetterGov.PH' });
    await expect(link).toHaveAttribute('href', 'https://bettergov.ph/');
    const img = link.locator('img');
    await img.scrollIntoViewIfNeeded();
    await expect(img).toHaveAttribute('alt', 'BetterGov.PH');
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    // Rendered shape matches the artwork's declared proportions (width/height from its viewBox).
    const { declared, shown } = await img.evaluate((el: HTMLImageElement) => ({
      declared: Number(el.getAttribute('width')) / Number(el.getAttribute('height')),
      shown: el.getBoundingClientRect().width / el.getBoundingClientRect().height,
    }));
    expect(declared).toBeGreaterThan(3);
    expect(Math.abs(shown - declared)).toBeLessThan(0.05);
    await link.focus();
    await expect(link).toBeFocused();
  });

  test('long-form pages list their sections, and each link reaches its heading', async ({ page }) => {
    for (const path of ['/methodology/', '/about/', '/privacy/', '/accessibility/', '/fil/methodology/']) {
      await page.goto(path);
      const toc = page.locator('main nav').first();
      const hrefs = await toc.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')!));
      expect(hrefs.length, path).toBeGreaterThan(3);
      for (const h of hrefs) await expect(page.locator(`main h2${h}`), `${path} ${h}`).toHaveCount(1);
    }
  });

  test('the author is in the metadata only', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', 'Ramon Logan Jr.');
    await expect(page.locator('body')).not.toContainText('Ramon Logan');
  });
});

test.describe('BetterGov.PH and community links', () => {
  const external = async (link: import('@playwright/test').Locator, href: string) => {
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /\bnoopener\b/);
    await expect(link).toHaveAttribute('rel', /\bnoreferrer\b/);
  };

  test('the About page invites readers to learn about BetterGov.PH', async ({ page }) => {
    await page.goto('/about/');
    const panel = page.getByRole('region', { name: 'CrimeWatch is a BetterGov.PH project' });
    await expect(panel).toBeVisible();
    // It sits with the section that explains the project's independence.
    await expect(page.locator('#independence ~ section[aria-labelledby="about-bettergov"]')).toHaveCount(1);
    const cta = panel.getByRole('link', { name: /^About BetterGov\.PH/ });
    await external(cta, 'https://about.bettergov.ph/');
    await cta.focus();
    await expect(cta).toBeFocused();
  });

  test('the Filipino About page has the same call to action', async ({ page }) => {
    await page.goto('/fil/about/');
    await external(page.getByRole('link', { name: /^Tungkol sa BetterGov\.PH/ }), 'https://about.bettergov.ph/');
  });

  test('the footer About column links to volunteering and the source code', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer');
    await external(footer.getByRole('link', { name: /^Volunteer/ }), 'https://about.bettergov.ph/volunteer/');
    await external(footer.getByRole('link', { name: /^GitHub/ }), 'https://github.com/ramonloganjr/crimewatch');
    // Both sit in the About column, after the site's own pages.
    const about = footer.locator('div', { has: page.getByRole('heading', { name: 'About', exact: true }) }).last();
    await expect(about.getByRole('link')).toHaveText(['About and governance', 'Privacy', 'Accessibility', 'Data disclaimer', 'Report an error', /Volunteer/, /GitHub/]);
  });
});

test.describe('header, page masthead and footer branding', () => {
  test('"by BetterGov.PH" sits under the header logo, right-aligned, at every width', async ({ page }) => {
    for (const width of [1280, 768, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const lockup = page.locator('[data-masthead-logo]');
      const logo = lockup.locator('img');
      const byline = lockup.locator('[data-masthead-byline]');
      await expect(byline).toHaveText('by BetterGov.PH');
      const l = (await logo.boundingBox())!;
      const b = (await byline.boundingBox())!;
      expect(b.y, `${width}px: below the logo`).toBeGreaterThanOrEqual(l.y + l.height - 1);
      expect(Math.abs(b.x + b.width - (l.x + l.width)), `${width}px: right edges align`).toBeLessThan(2);
      expect(b.width, `${width}px: no wider than the logo`).toBeLessThanOrEqual(l.width);
    }
  });

  test('every page title band is #274fd8 with white text', async ({ page }) => {
    for (const path of ['/about/', '/data/', '/regions/ncr/', '/developers/', '/fil/methodology/']) {
      await page.goto(path);
      const band = page.locator('[data-page-masthead]');
      await expect(band, path).toHaveCSS('background-color', 'rgb(39, 79, 216)');
      await expect(band.locator('h1'), path).toHaveCSS('color', 'rgb(255, 255, 255)');
    }
  });

  test('the footer uses the footer logo', async ({ page }) => {
    await page.goto('/');
    const img = page.locator('footer img').first();
    await expect(img).toHaveAttribute('src', /crimewatch-footer/);
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  });

  test('the footer links to BetterGov.PH on Facebook, Instagram and LinkedIn, in matching square tiles', async ({ page }) => {
    await page.goto('/');
    const list = page.getByRole('list', { name: 'BetterGov.PH on social media' });
    const links = list.getByRole('link');
    await expect(links).toHaveCount(3);
    const expected = [
      ['Facebook', 'https://www.facebook.com/bettergovph'],
      ['Instagram', 'https://www.instagram.com/bettergovph'],
      ['LinkedIn', 'https://www.linkedin.com/company/bettergovph/'],
    ];
    for (const [i, [network, href]] of expected.entries()) {
      const link = links.nth(i);
      await expect(link).toHaveAccessibleName(`BetterGov.PH on ${network} (opens in a new tab)`);
      await expect(link).toHaveAttribute('href', href!);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /\bnoopener\b/);
      await expect(link).toHaveAttribute('rel', /\bnoreferrer\b/);
    }
    await list.scrollIntoViewIfNeeded();
    const boxes = await links.evaluateAll(as => as.map(a => a.getBoundingClientRect().toJSON() as DOMRect));
    for (const b of boxes) {
      expect(b.width).toBe(44);
      expect(b.height).toBe(44);
      expect(b.top).toBe(boxes[0]!.top);
    }
    // Directly under the Data v1 and Open source labels.
    const chips = page.locator('footer').getByText('Open source', { exact: true });
    const c = (await chips.boundingBox())!;
    expect(boxes[0]!.top).toBeGreaterThan(c.y + c.height);
    expect(boxes[0]!.top - (c.y + c.height)).toBeLessThan(24);
    // Keyboard: each tile takes focus with a visible ring.
    await links.first().focus();
    await expect(links.first()).toBeFocused();
    const outline = await links.first().evaluate(el => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });
});

test.describe('developers page', () => {
  test('documents the API and MCP server, with working section links', async ({ page }) => {
    await page.goto('/developers/');
    await expect(page.locator('h1')).toHaveText('Developers: API and MCP');
    await expect(page.getByText('https://crimewatch.bettergov.ph/mcp', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-mcp-tools] li')).toHaveCount(10);
    const toc = page.getByRole('navigation', { name: 'On this page' });
    const hrefs = await toc.locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')!));
    expect(hrefs.length).toBeGreaterThan(4);
    for (const h of hrefs) await expect(page.locator(`main ${h}`), h).toHaveCount(1);
    // Code blocks wrap instead of scrolling sideways, even on a phone.
    await page.setViewportSize({ width: 360, height: 800 });
    const overflow = await page.locator('[data-code-block] pre').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).length);
    expect(overflow).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('is linked from the footer and the open data page', async ({ page }) => {
    await page.goto('/data/');
    await expect(page.locator('#api ~ div a[href="/developers/"], main a[href="/developers/"]').first()).toBeVisible();
    await expect(page.locator('footer').getByRole('link', { name: 'API and MCP for developers' })).toHaveAttribute('href', '/developers/');
  });

  test('the machine-readable references are published', async ({ request }) => {
    const openapi = await request.get('/openapi.json');
    expect(openapi.ok()).toBe(true);
    expect((await openapi.json()).openapi).toBe('3.1.0');
    const llms = await request.get('/llms.txt');
    expect(await llms.text()).toContain('https://crimewatch.bettergov.ph/mcp');
  });
});
