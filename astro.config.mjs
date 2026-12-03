// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { AstroPWAIntegration } from '@vite-pwa/astro';
import { DEFAULT_LANG, FIL_LAUNCHED, LANG_TAG, LOCALES } from './src/i18n/config.ts';
import { webManifest } from './src/lib/pwa.ts';

// Set SITE_URL in the deployment environment (e.g. Vercel project settings)
// so canonical URLs, Open Graph tags and the sitemap point at the real domain.
const site = process.env.SITE_URL ?? 'https://crimewatch.bettergov.ph';

export default defineConfig({
  site,
  trailingSlash: 'always',
  build: { format: 'directory' },
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  // English is served unprefixed; Filipino under /fil/ (src/pages/fil).
  i18n: {
    locales: [...LOCALES],
    defaultLocale: DEFAULT_LANG,
    routing: { prefixDefaultLocale: false, redirectToDefaultLocale: false },
  },
  integrations: [
    react(),
    sitemap({
      // /fil/ pages are listed while the Filipino edition is launched (FIL_LAUNCHED).
      filter: page => !page.includes('/offline') && (FIL_LAUNCHED || !new URL(page).pathname.startsWith('/fil/')),
      i18n: { defaultLocale: DEFAULT_LANG, locales: LANG_TAG },
    }),
    AstroPWAIntegration({
      registerType: 'autoUpdate',
      injectRegister: false,
      // English manifest; the Filipino one is src/pages/fil/manifest.webmanifest.ts.
      manifest: webManifest('en'),
      workbox: {
        // Precache only what the first visit needs to work offline: the app
        // shell, Latin font subsets, core pages, and the dashboard's data and
        // map. Region and place pages, other subsets and the large downloads
        // are cached when first opened (see runtimeCaching), so installing
        // the service worker stays light on slow and metered connections.
        globPatterns: [
          '_astro/*.{js,css}',
          '_astro/*-latin-wght-normal.*.woff2',
          'favicon.svg',
          'favicon.ico',
          'icons/icon-192.png',
          'index.html',
          '{dashboard,national,latest,regions,methodology,offline}/index.html',
          'data/v1/dashboard.json',
          'geo/regions.topo.json',
        ],
        globIgnores: ['places/**'],
        navigateFallback: null,
        runtimeCaching: [
          {
            // Pages only: the live API and MCP endpoints are never cached by the service worker.
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !/^\/(api|mcp)(\/|$)/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'pages',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 200 },
              precacheFallback: { fallbackURL: '/offline/' },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/_astro/') || url.pathname.startsWith('/icons/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'assets',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/data/') || url.pathname.startsWith('/geo/'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'datasets',
              expiration: { maxEntries: 60 },
            },
          },
        ],
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      // Never inline fonts as data: URLs: the Content-Security-Policy in
      // vercel.json allows fonts only from the site itself (font-src 'self').
      // Other small assets may still be inlined as usual.
      assetsInlineLimit: filePath => (/\.(woff2?|ttf|otf)$/i.test(filePath) ? false : undefined),
    },
  },
});
