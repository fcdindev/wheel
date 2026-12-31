import process from 'node:process';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// База приложения:
//  - '/'       — локальная разработка/предпросмотр и корень домена (по умолчанию);
//  - '/wheel/' — GitHub Pages для проекта https://fcdindev.github.io/wheel/.
// В workflow деплоя (GitHub Actions) задаётся переменная окружения VITE_BASE=/wheel/.
const rawBase = process.env.VITE_BASE || '/';
const appBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

export default defineConfig({
  base: appBase,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Колесо баланса',
        short_name: 'Баланс',
        description: 'Личное колесо баланса: 8 сфер жизни, оценки 1–10, заметки и история версий.',
        lang: 'ru',
        start_url: appBase,
        scope: appBase,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F3F1EC',
        theme_color: '#F3F1EC',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
  },
});
