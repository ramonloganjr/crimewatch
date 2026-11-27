/**
 * The browser tests in Firefox, desktop Safari (WebKit) and an iPhone-sized
 * Safari, against the built site. Needs the browsers once:
 *
 *   npx playwright install firefox webkit
 *   npm run build && npm run test:browsers
 */
import { defineConfig, devices } from '@playwright/test';
import e2e from './playwright.e2e.config';

export default defineConfig({
  ...e2e,
  outputDir: 'test-results/browsers',
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile-safari', use: { ...devices['iPhone 13'] } },
  ],
});
