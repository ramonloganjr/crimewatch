/**
 * Browser smoke tests against the built site (`dist/`): every page type
 * loads without script errors, the interactive parts hydrate, and their
 * loading, empty and error states behave. Run `npm run build` first, then
 * `npm run test:e2e`. Shares the server settings of the accessibility suite.
 */
import { defineConfig, devices } from '@playwright/test';
import a11y from './playwright.a11y.config';

export default defineConfig({
  ...a11y,
  testDir: 'tests/e2e',
  outputDir: 'test-results/e2e',
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-e2e' }]] : [['list']],
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
