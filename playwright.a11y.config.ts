/**
 * Accessibility and layout checks against the built site (`dist/`).
 * Run `npm run build` first, then `npm run test:a11y`.
 * See docs/BLUEPRINT.md §14.
 */
import { defineConfig, devices } from '@playwright/test';
import { DISCLAIMER_STORAGE_KEY, DISCLAIMER_VERSION } from './src/lib/disclaimer';

const PORT = 4321;
const HOST = '127.0.0.1';
const CI = !!process.env.CI;

export default defineConfig({
  testDir: 'tests/a11y',
  outputDir: 'test-results/a11y',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  reporter: CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],
  use: {
    baseURL: `http://${HOST}:${PORT}`,
    // The service worker would cache pages between tests; check what the
    // server sends, as a first-time visitor sees it.
    serviceWorkers: 'block',
    // A visitor who has acknowledged the current data disclaimer, so the
    // suites test the site itself. tests/*/gate.spec.ts start without it.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://${HOST}:${PORT}`,
          localStorage: [{ name: DISCLAIMER_STORAGE_KEY, value: JSON.stringify({ version: DISCLAIMER_VERSION, acceptedAt: '2026-01-01T00:00:00.000Z' }) }],
        },
      ],
    },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 5'], viewport: { width: 360, height: 780 } },
    },
  ],
  webServer: {
    command: `npx astro preview --port ${PORT} --host ${HOST}`,
    url: `http://${HOST}:${PORT}/`,
    reuseExistingServer: !CI,
    timeout: 60_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
