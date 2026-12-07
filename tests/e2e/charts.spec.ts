/**
 * The chart views, in a real browser: linked highlighting across the
 * dashboard, keyboard use, comparisons that respect changes in method,
 * the national crime mix, the monthly calendar, the region comparison,
 * and reduced motion. Run against the built site (`npm run build`).
 */
import { test, expect, type Page } from '@playwright/test';

/** Wait until the island holding `selector` has hydrated (islands below the fold hydrate when visible). */
const hydrated = (page: Page, selector: string) =>
  page.waitForFunction(sel => {
    const island = document.querySelector(sel)?.closest('astro-island');
    return !!island && !island.hasAttribute('ssr');
  }, selector);

/**
 * Scroll the island in `section` into view until it has hydrated. Scrolling
 * once is not enough on the homepage: the page shifts as the map's data
 * arrives, which can carry an island back out of view.
 */
const hydrateSection = (page: Page, section: string) =>
  expect(async () => {
    const done = await page.evaluate(sel => {
      const island = document.querySelector(`${sel} astro-island`);
      if (!island) return false;
      if (!island.hasAttribute('ssr')) return true;
      (island.firstElementChild ?? island.parentElement)?.scrollIntoView({ block: 'start' });
      return false;
    }, section);
    expect(done).toBe(true);
  }).toPass({ timeout: 15_000 });

const reveal = async (page: Page, headingId: string) => {
  await page.locator(`#${headingId}`).scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
};

test.describe('dashboard views', () => {
  test('pointing at a region highlights it on the map and in the details panel', async ({ page }) => {
    await page.goto('/dashboard/?i=poi_index_rate&y=2024');
    const ncr = page.locator('svg[role=group] path[role=button][aria-label^="National Capital Region"]');
    await ncr.hover();
    await expect(ncr).toHaveAttribute('stroke', '#0C1B33');
    await expect(page.locator('[data-region-panel]')).toContainText('National Capital Region');
    await expect(page.locator('[data-region-panel]').getByRole('link', { name: 'Open the NCR page' })).toHaveAttribute('href', '/regions/ncr/');
  });

  test('a selected region keeps its colour when another is removed', async ({ page }) => {
    await page.goto('/dashboard/?i=poi_index_rate&y=2024&c=ncr,car');
    const chip = (name: string) => page.getByRole('list', { name: 'Highlighted regions' }).getByRole('button', { name: new RegExp(name) });
    const swatch = (name: string) => chip(name).locator('span').first();
    const carColour = await swatch('Cordillera').evaluate(el => getComputedStyle(el).backgroundColor);
    await chip('National Capital Region').click();
    await expect(chip('National Capital Region')).toHaveCount(0);
    expect(await swatch('Cordillera').evaluate(el => getComputedStyle(el).backgroundColor)).toBe(carColour);
    await expect(page).toHaveURL(/[?&]c=car(&|$)/);
  });

  test('change between years lists every region and states the comparison', async ({ page }) => {
    await page.goto('/dashboard/?i=poi_index_rate&y=2024');
    await reveal(page, 'change-h');
    const list = page.getByRole('list', { name: 'Change from 2023 to 2024, by region' });
    await expect(list.getByRole('listitem')).toHaveCount(18);
    // Table 17.3 derived rate: Davao Region rose by more than half (flagged for review).
    await expect(list).toContainText('Davao Region: +50.2%, higher in 2024');
  });

  test('offers only years with regional figures to compare with', async ({ page }) => {
    // Regional figures start in 2020, after the 2020 change in what is counted,
    // so no comparison here crosses it (tests/stats.test.ts covers the rule).
    await page.goto('/dashboard/?i=all_incidents_rate&y=2024&b=2020');
    await reveal(page, 'change-h');
    await expect(page.getByRole('list', { name: /Change from 2020 to 2024/ })).toBeVisible();
    // The comparison year selector offers only years with regional figures.
    const options = await page.locator('#dash-base option').allTextContents();
    expect(options).toEqual(['2023', '2022', '2021', '2020']);
  });

  test('the heatmap is a table that works with the arrow keys and sets the year', async ({ page }) => {
    await page.goto('/dashboard/?i=murder_rate&y=2024&v=heatmap');
    await reveal(page, 'time-h');
    const grid = page.getByRole('grid', { name: 'Murder victims per 100,000 population by region and year' });
    await expect(grid).toBeVisible();
    await expect(grid.getByRole('row')).toHaveCount(1 + 1 + 18); // header, Philippines, regions
    const first = grid.locator('[role=gridcell][tabindex="0"]');
    await first.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(grid.locator('[role=gridcell]:focus')).toContainText(/Philippines: [\d.]+ in 2022/);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/[?&]y=2022/);
    await expect(page.locator('#dash-year')).toHaveValue('2022');
  });

  test('missing regional figures are shown as missing, never as low values', async ({ page }) => {
    // The safety survey was not run in 2021: its column stays, hatched.
    await page.goto('/dashboard/?i=feel_safe&y=2024&v=heatmap');
    await reveal(page, 'time-h');
    const grid = page.getByRole('grid', { name: /by region and year/ });
    await expect(grid.getByRole('columnheader')).toHaveText(['Region', '2019', '2020', '2021', '2022', '2023', '2024']);
    const cell = page.getByRole('gridcell', { name: /National Capital Region: not available for 2021/i });
    await expect(cell).toHaveClass(/no-data-swatch/);
  });

  test('the heatmap shows the years with regional figures, so neither its national row nor its legend reaches across a change in method', async ({ page }) => {
    // The index crime rate changed method in 2019; regional figures start in 2023.
    await page.goto('/dashboard/?i=poi_index_rate&y=2024&v=heatmap');
    await reveal(page, 'time-h');
    const figure = page.locator('figure[data-chart=chart-heatmap]');
    const grid = figure.getByRole('grid', { name: /by region and year/ });
    await expect(grid.getByRole('columnheader')).toHaveText(['Region', '2023', '2024']);
    // 103.4 is the 2017 national rate, which used to stretch the top colour class.
    const legend = figure.getByRole('list', { name: 'Legend' });
    await expect(legend).toBeVisible();
    await expect(legend).not.toContainText('103.4');
    await expect(figure).toContainText('Columns run from the first to the latest year with regional figures.');

    // All incidents: the change in what is counted is in 2020, the first column.
    await page.selectOption('#dash-indicator', 'all_incidents_rate');
    await expect(grid.getByRole('columnheader')).toHaveText(['Region', '2020', '2021', '2022', '2023', '2024']);
    await expect(grid.getByRole('gridcell', { name: /^Philippines: [\d.,]+ in 2020$/ })).toHaveCount(1);
  });

  test('on a phone the region names stay in view while the years scroll, and the keyboard keeps cells clear of them', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/dashboard/?i=murder_rate&y=2024&v=heatmap');
    await reveal(page, 'time-h');
    const grid = page.getByRole('grid', { name: /by region and year/ });
    const scroller = grid.locator('xpath=..');
    // Wider than the screen, and scrolled to the latest years.
    await expect.poll(() => scroller.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollLeft > 0)).toBe(true);
    const box = (await scroller.boundingBox())!;
    const ncr = (await grid.getByRole('rowheader').filter({ hasText: 'NCR' }).boundingBox())!;
    expect(ncr.x).toBeGreaterThanOrEqual(box.x - 1);
    expect(ncr.x).toBeLessThan(box.x + 8);

    // Walk back to the first year: every focused cell is fully clear of the
    // names, and its readout is fully on screen.
    const national = grid.getByRole('rowheader').filter({ hasText: 'Philippines' });
    await grid.locator('[role=gridcell][tabindex="0"]').focus();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ArrowLeft');
      const cell = (await grid.locator('[role=gridcell]:focus').boundingBox())!;
      const label = (await national.boundingBox())!;
      expect(cell.x).toBeGreaterThanOrEqual(label.x + label.width);
      const readout = page.getByText(`Philippines · ${2023 - i}`, { exact: true }).locator('xpath=..');
      await expect(readout).toBeVisible();
      const tip = (await readout.boundingBox())!;
      expect(tip.x).toBeGreaterThanOrEqual(0);
      expect(tip.x + tip.width).toBeLessThanOrEqual(360);
    }
    await expect(grid.locator('[role=gridcell]:focus')).toContainText(/Philippines: [\d.]+ in 2016/);
  });

  test('the heatmap offers to show a year only where that year has regional figures, and stays compact with few years', async ({ page }) => {
    await page.goto('/dashboard/?i=feel_safe&y=2024&v=heatmap');
    await reveal(page, 'time-h');
    const grid = page.getByRole('grid', { name: /by region and year/ });
    // 2021 has no regional figures, so it cannot be shown on the map.
    await grid.getByRole('gridcell', { name: /^National Capital Region: not available for 2021$/i }).hover();
    await expect(page.getByText('National Capital Region · 2021', { exact: true })).toBeVisible();
    await expect(page.getByText('Select to show 2021 in every view')).toHaveCount(0);
    await grid.getByRole('gridcell', { name: /^National Capital Region: .+ in 2022$/ }).hover();
    await expect(page.getByText('Select to show 2022 in every view')).toBeVisible();

    // Two years do not stretch into bars across the page.
    await page.selectOption('#dash-indicator', 'poi_index_rate');
    await expect(grid.getByRole('columnheader')).toHaveCount(3);
    expect((await grid.boundingBox())!.width).toBeLessThanOrEqual(140 + 2 * 88 + 1);
  });

  test('the heatmap keeps one cell to tab to when another indicator has fewer years', async ({ page }) => {
    await page.goto('/dashboard/?i=murder_rate&y=2024&v=heatmap');
    await reveal(page, 'time-h');
    const grid = page.getByRole('grid', { name: /by region and year/ });
    await expect(grid.locator('[role=gridcell][tabindex="0"]')).toHaveCount(1);
    await page.selectOption('#dash-indicator', 'poi_index_rate');
    await expect(grid.getByRole('columnheader')).toHaveCount(3);
    const stop = grid.locator('[role=gridcell][tabindex="0"]');
    await expect(stop).toHaveCount(1);
    await stop.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(grid.locator('[role=gridcell]:focus')).toContainText(/Philippines: [\d.]+ in 2023/);
  });

  test('the ridgeline and the bubble chart respond to the keyboard', async ({ page }) => {
    await page.goto('/dashboard/?i=poi_index_rate&y=2024&v=ridges');
    await reveal(page, 'time-h');
    await expect(page.getByText(/Ridgelines need at least three years/)).toBeVisible();
    await page.getByRole('button', { name: /Show the murder rate/ }).click();
    await expect(page).toHaveURL(/i=murder_rate/);
    const ridges = page.getByRole('group', { name: /each region's trend/ });
    await ridges.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('[aria-live=polite]').filter({ hasText: /Cordillera Administrative Region: [\d.]+ in 2024/ })).toHaveCount(1);

    await page.goto('/dashboard/?i=poi_index_rate&y=2024');
    await reveal(page, 'compare-h');
    const bubble = page.getByRole('group', { name: /Population, recorded incidents and rate by region, 2024/ });
    await bubble.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/: rate [\d.]+, [\d,]+ recorded, population [\d.,]+[KM]?/)).toBeAttached();
  });

  test('the line chart can show every series relative to its first year', async ({ page }) => {
    await page.goto('/dashboard/?i=murder_rate&y=2024&c=ncr');
    await reveal(page, 'time-h');
    await page.getByText('Indexed (first year = 100)').click();
    await expect(page.getByText('Each line is shown relative to its own value in 2016 (= 100)')).toBeVisible();
  });
});

test.describe('national crime mix', () => {
  test('the treemap follows the year and zooms into a group', async ({ page }) => {
    await page.goto('/national/');
    const treemap = page.getByRole('group', { name: /Treemap of peace-and-order crimes recorded in/ });
    await treemap.scrollIntoViewIfNeeded();
    await hydrated(page, '[aria-label^="Treemap"]');
    await expect(page.locator('[data-tile="special-laws"]')).toBeVisible();
    await page.getByRole('group', { name: 'Year', exact: true }).getByText('2019', { exact: true }).click();
    await expect(page.getByText('What was recorded in 2019')).toBeVisible();
    // 2019 has no separate "other non-index" line (counted elsewhere before 2020).
    await expect(page.locator('[data-tile="other-nonindex"]')).toHaveCount(0);
    await treemap.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Back to Peace and order crimes' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Back to Peace and order crimes' })).toHaveCount(0);
  });

  test('picking a year in the stacked area shows it in the treemap', async ({ page }) => {
    await page.goto('/national/');
    const area = page.getByRole('group', { name: /Stacked area chart of index crimes by type/ });
    await area.scrollIntoViewIfNeeded();
    await hydrated(page, '[aria-label^="Stacked area"]');
    await area.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(page.getByText('What was recorded in 2023')).toBeVisible();
    await page.getByText('Shares (%)').click();
    await expect(page.getByText('Index crimes by type as a share of all index crimes, 2018–2024')).toBeVisible();
  });
});

test('the monthly calendar shows announced months, gaps and the conflicting January', async ({ page }) => {
  await page.goto('/latest/');
  const cal = page.locator('figure', { has: page.locator('#cal-title') });
  await cal.scrollIntoViewIfNeeded();
  const y2026 = cal.locator('section', { has: page.locator('#cal-2026') });
  await expect(y2026.getByRole('listitem').first()).toContainText('2,449');
  await expect(y2026.getByRole('listitem').first()).toContainText('2,581');
  await expect(y2026.getByRole('listitem').first()).toContainText('Two different figures reported for this period');
  await expect(cal.locator('section', { has: page.locator('#cal-2025') }).getByRole('listitem').nth(1)).toHaveClass(/no-data-swatch/);
});

test('a region page places the region among all regions without ranking it', async ({ page }) => {
  await page.goto('/regions/central-visayas/');
  const strip = page.locator('[data-standing="poi_index_rate"]');
  await strip.scrollIntoViewIfNeeded();
  await expect(strip).toContainText(/in 2024: (above|below|equal to) the median of the 17 regions/);
  await expect(strip).not.toContainText(/rank|safest|most dangerous/i);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('charts appear at their final values at once', async ({ page }) => {
    await page.goto('/dashboard/?i=poi_index_rate&y=2024');
    await reveal(page, 'change-h');
    const bar = page.getByRole('list', { name: /Change from 2023 to 2024/ }).locator('li').nth(1).locator('span.absolute.top-0');
    const w1 = await bar.evaluate(el => el.getBoundingClientRect().width);
    await page.waitForTimeout(700);
    const w2 = await bar.evaluate(el => el.getBoundingClientRect().width);
    expect(w1).toBeGreaterThan(0);
    expect(Math.abs(w2 - w1)).toBeLessThan(0.5);
  });
});

test.describe('homepage crime map', () => {
  const home = async (page: Page) => {
    await page.goto('/');
    // The map hydrates when its section scrolls into view.
    await page.locator('section[aria-labelledby=home-map-h]').scrollIntoViewIfNeeded();
    const map = page.locator('[data-home-map]');
    await expect(map.locator('svg[role=group] path[role=button]')).toHaveCount(17);
    return map;
  };

  test('shows every region on the light-blue-to-deep-red scale, with a legend and missing data hatched', async ({ page }) => {
    const map = await home(page);
    const legend = map.locator('[data-map-legend]');
    await expect(legend).toContainText('0 · none recorded');
    await expect(legend).toContainText('Highest region in 2024');
    await expect(legend.getByText('Colour scale from 0 (light blue) to')).toBeAttached();
    // The highest region is the deepest red; every fill is on the gradient.
    const fills = await map.locator('path[data-region]').evaluateAll(els => els.map(e => e.getAttribute('fill')));
    expect(fills).toContain('#890122');
    // A year without regional figures for this indicator is not offered.
    expect(await map.locator('select option').allTextContents()).toEqual(['2024', '2023']);
  });

  test('pointing at a region shows its figure and compares it with the national one', async ({ page }) => {
    const map = await home(page);
    await map.locator('path[data-region="1300000000"]').hover();
    const panel = map.locator('[data-home-region]');
    await expect(panel).toContainText('National Capital Region');
    await expect(panel).toContainText(/(Higher|Lower) than the national figure \([\d.]+\)\./);
    await expect(map.locator('[data-map-legend]')).toContainText(/NCR [\d.]+/);
  });

  test('switching indicator and year redraws the same map, and the dashboard shows identical colours', async ({ page }) => {
    const map = await home(page);
    await map.getByText('Murder rate', { exact: true }).click();
    await map.locator('select').selectOption('2019');
    await expect(map.locator('[data-map-legend]')).toContainText('Highest region in 2019');
    const homeFill = await map.locator('path[data-region="0700000000"]').getAttribute('fill');
    // Select it by keyboard (its outline's centre falls in the sea between its islands).
    await map.locator('path[data-region="0700000000"]').focus();
    await page.keyboard.press('Enter');
    const link = map.locator('[data-home-dashboard]');
    await expect(link).toHaveAttribute('href', '/dashboard/?i=murder_rate&y=2019&c=central-visayas');
    await link.click();
    await expect(page).toHaveURL(/i=murder_rate&y=2019/);
    const dashFill = await page.locator('section[aria-labelledby=map-h] path[data-region="0700000000"]').getAttribute('fill');
    expect(dashFill).toBe(homeFill);
  });

  test('the heatmap below the map shows only years with regional figures, and sets the map year', async ({ page }) => {
    const map = await home(page);
    await page.locator('[data-home-linked]').scrollIntoViewIfNeeded();
    const grid = page.getByRole('grid', { name: 'Index crimes per 100,000 population by region and year' });
    // Regional index crime rates start in 2023; the national row before them would sit across the 2019 change in method.
    await expect(grid.locator('thead th[scope=col]')).toHaveText(['Region', '2023', '2024']);
    await grid.locator('[role=gridcell][tabindex="0"]').focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(map.locator('select')).toHaveValue('2023');
    // Murder rates are published by region for every year from 2016.
    await map.getByText('Murder rate', { exact: true }).click();
    const murder = page.getByRole('grid', { name: 'Murder victims per 100,000 population by region and year' });
    await expect(murder.locator('thead th[scope=col]')).toHaveText(['Region', ...Array.from({ length: 9 }, (_, i) => String(2016 + i))]);
  });

  test('indicators that are not crime levels keep neutral navy classes on the dashboard', async ({ page }) => {
    await page.goto('/dashboard/?i=all_cse&y=2024');
    const fills = await page.locator('section[aria-labelledby=map-h] path[data-region]').evaluateAll(els => els.map(e => e.getAttribute('fill')));
    expect(fills.filter(f => f && f.startsWith('#')).every(f => ['#93b1f1', '#5e8dea', '#2f68df', '#0a44bd', '#08286e'].includes(f!))).toBe(true);
  });
});

test.describe('homepage dashboard', () => {
  const section = async (page: Page, headingId: string, island: string) => {
    await hydrateSection(page, `section[aria-labelledby=${headingId}]`);
    return page.locator(island);
  };
  const pickYear = (snap: ReturnType<Page['locator']>, year: string) => snap.locator('fieldset').first().locator('label').filter({ hasText: new RegExp(`^${year}$`) }).click();

  test('the headline tiles chart every published year, and the table keeps gaps as gaps', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-home-kpis] [data-sparkline] svg[role=img]')).toHaveCount(5);
    const table = page.locator('[data-kpi-table]');
    await table.locator('summary').click();
    // The share who feel safe has no published figure for 2021: the table says so instead of showing a number.
    const row = table.locator('tbody tr').filter({ has: page.locator('th', { hasText: /^2021$/ }) });
    await expect(row.locator('td').last()).toHaveText('No data');
  });

  test('the trend chart switches measure, keeping one axis', async ({ page }) => {
    await page.goto('/');
    const trends = await section(page, 'home-trends-h', '[data-home-trends]');
    await trends.locator('label').filter({ hasText: /^Crime rates$/ }).click();
    await expect(trends.getByRole('radio', { name: 'Crime rates' })).toBeChecked();
    await expect(trends).toContainText('Index and non-index crimes per 100,000 people');
  });

  test('the total is split into shares only when its parts add up to it', async ({ page }) => {
    await page.goto('/');
    const snap = await section(page, 'home-mix-h', '[data-home-snapshot]');
    const comp = snap.locator('figure[data-chart=home-composition]');
    await expect(comp).toContainText('All incidents recorded in 2024, by kind');
    await comp.locator('[data-composition]').focus();
    await page.keyboard.press('ArrowRight');
    await expect(comp.locator('p[aria-live]')).toHaveText(/^.+: [\d,]+ \([\d.]+% of the total\)$/);
    // Until 2019 the total left out public safety incidents: the peace-and-order split is shown, with the reason.
    await pickYear(snap, '2019');
    await expect(comp).toContainText('Peace-and-order crimes recorded in 2019, by kind');
    await expect(comp).toContainText('Until 2019 the total did not include public safety incidents');
    await expect(snap.locator('figure[data-chart=home-types]')).toContainText('Index crimes by type, 2019');
  });

  test('index crime types are drawn largest first, and read aloud in the same order', async ({ page }) => {
    await page.goto('/');
    const snap = await section(page, 'home-mix-h', '[data-home-snapshot]');
    const types = snap.locator('figure[data-chart=home-types]');
    const drawn = await types.locator('[data-type-rows] > [data-type]').evaluateAll(els =>
      els
        .map(e => ({ rank: Number((e as HTMLElement).dataset.rank), label: e.firstElementChild!.textContent!.trim() }))
        .sort((a, b) => a.rank - b.rank)
        .map(x => x.label)
    );
    const read = await types.locator('ol[aria-label^="Index crimes by type"] > li').allTextContents();
    expect(read).toHaveLength(drawn.length);
    read.forEach((text, i) => expect(text.startsWith(`${drawn[i]}:`), text).toBe(true));
    const values = read.map(s => s.match(/: ([\d,]+) \(/)?.[1]).map(v => (v ? Number(v.replace(/,/g, '')) : null));
    const known = values.filter((v): v is number => v !== null);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    expect(values.slice(known.length).every(v => v === null)).toBe(true);
    await types.locator('[data-type-bars]').focus();
    await page.keyboard.press('ArrowDown');
    await expect(types.locator('p[aria-live=polite]')).toContainText(read[0]!);
  });

  test('a ratio with no figure for the year is shown as missing, never as zero', async ({ page }) => {
    await page.goto('/');
    const snap = await section(page, 'home-mix-h', '[data-home-snapshot]');
    // The share who feel safe has no published figure for 2023.
    await pickYear(snap, '2023');
    const meters = snap.locator('[data-meters] > li');
    await expect(meters.filter({ has: page.locator('.no-data-swatch') })).not.toHaveCount(0);
    await expect(meters.filter({ has: page.locator('.no-data-swatch') }).first()).toContainText(/No data|Not available|No published figure/);
  });

  test('picking a year in the stacked area shows it in the charts above', async ({ page }) => {
    await page.goto('/');
    const snap = await section(page, 'home-mix-h', '[data-home-snapshot]');
    const area = snap.getByRole('group', { name: /Stacked area chart of index crimes by type/ });
    await area.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(snap.getByRole('radio', { name: '2023' })).toBeChecked();
    await expect(snap.locator('figure[data-chart=home-types]')).toContainText('Index crimes by type, 2023');
  });
});

test.describe('homepage dashboard, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('the type bars move to their new rank at once', async ({ page }) => {
    await page.goto('/');
    await hydrateSection(page, 'section[aria-labelledby=home-mix-h]');
    const snap = page.locator('[data-home-snapshot]');
    await snap.locator('fieldset').first().locator('label').filter({ hasText: /^2018$/ }).click();
    await expect(snap.locator('figure[data-chart=home-types]')).toContainText('Index crimes by type, 2018');
    const rows = await snap.locator('[data-type-rows] > [data-type]').evaluateAll(els =>
      els.map(e => ({ rank: Number((e as HTMLElement).dataset.rank), y: new DOMMatrix(getComputedStyle(e).transform).m42 }))
    );
    for (const r of rows) expect(r.y).toBe(r.rank * 40);
  });
});
