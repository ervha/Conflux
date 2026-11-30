import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { sitemapPlugin } from './sitemapPlugin.ts';
import { sitePages } from './src/sitePages.ts';
import { initialThemeScript } from './src/theme/initialTheme.ts';

// 公開先のベースパス。専用ドメイン（conflux.reiun.com）のルートから配信する。
const BASE_PATH = '/';
const editorEntry = path.resolve(import.meta.dirname, 'index.html');

export default defineConfig({
  base: BASE_PATH,
  plugins: [
    react(),
    tailwindcss(),
    sitemapPlugin(),
    {
      name: 'conflux-initial-theme',
      transformIndexHtml: {
        order: 'pre',
        handler(_html, { filename }) {
          return [
            {
              tag: 'script',
              injectTo: 'head',
              children: initialThemeScript(path.resolve(filename) === editorEntry),
            },
            {
              tag: 'style',
              injectTo: 'head',
              children: 'html { color-scheme: light; background-color: var(--background, Canvas); } html.dark { color-scheme: dark; }',
            },
          ];
        },
      },
    },
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: sitePages.map(({ path: pagePath }) =>
        path.resolve(import.meta.dirname, pagePath, 'index.html'),
      ),
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
  },
});
