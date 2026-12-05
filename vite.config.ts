/// <reference types="vitest/config" />
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

// GitHub Pages serves the repo at /<repo-name>/, so base, start_url and scope all match it.
const BASE = '/kalo/';

// Keep in sync with --bg in src/styles/tokens.css and the theme-color metas in index.html.
const BG_LIGHT = '#faf7f2';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  base: BASE,
  // Shown in Settings → About (declared in src/env.d.ts).
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    preact(),
    VitePWA({
      // 'prompt': a new service worker waits until the app says to activate it, so an update never
      // reloads the page mid-entry. src/lib/pwa.ts exposes the "update available" state for the M6
      // toast.
      registerType: 'prompt',
      // We register manually from src/lib/pwa.ts via `virtual:pwa-register`.
      injectRegister: false,
      // workbox.globPatterns below already precaches everything in public/ (icons included),
      // so don't list them a second time.
      includeManifestIcons: false,
      manifest: {
        id: BASE,
        name: 'Kalo',
        short_name: 'Kalo',
        description: 'A simple, private calorie and weight tracker.',
        lang: 'en',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: BG_LIGHT,
        background_color: BG_LIGHT,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Precache the whole app shell so it launches with no connection. (The plugin adds
        // manifest.webmanifest to the precache on its own.)
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    // Pin a timezone with DST so the date tests cover 23- and 25-hour days on every machine.
    env: { TZ: 'America/New_York' },
  },
});
