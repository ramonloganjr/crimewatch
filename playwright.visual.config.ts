/**
 * Visual regression checks for the charts against the built site (`dist/`).
 *
 *   npm run build
 *   npm run test:visual                      # compare with the saved images
 *   npm run test:visual -- --update-snapshots  # accept a deliberate change
 *
 * Screenshots differ slightly between operating systems (fonts, anti-
 * aliasing), so the reference images are kept per machine and are not
 * committed (see .gitignore); run once on a known-good build to create them.
 * Motion is turned off so every image shows the final state of the chart.
 */
import { defineConfig, devices } from '@playwright/test';
import a11y from './playwright.a11y.config';

export default defineConfig({
  ...a11y,
  testDir: 'tests/visual',
  outputDir: 'test-results/visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  reporter: [['list']],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide' } },
  use: { ...a11y.use, reducedMotion: 'reduce' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, reducedMotion: 'reduce' } },
    { name: 'mobile', use: { ...devices['Pixel 5'], viewport: { width: 360, height: 780 }, reducedMotion: 'reduce' } },
  ],
});
