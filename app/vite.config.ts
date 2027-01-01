import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import { sitemapPlugin } from './sitemapPlugin.ts';
import { sitePages } from './src/sitePages.ts';
import { initialThemeScript } from './src/theme/initialTheme.ts';

// 公開先のベースパス。専用ドメイン（conflux.reiun.com）のルートから配信する。
const BASE_PATH = '/';
const editorEntry = path.resolve(import.meta.dirname, 'index.html');
const adPages = new Set(['parts/', 'help/', 'changelog/', 'mcp/', 'sitemap/', 'privacy/', 'terms/']);
const adEntries = new Set(sitePages.filter(({ path: pagePath }) => adPages.has(pagePath))
  .map(({ path: pagePath }) => path.resolve(import.meta.dirname, pagePath, 'index.html')));

export default defineConfig(({ command, mode }) => {
  const previewEnabled = command === 'serve' || mode === 'local-preview';

  return {
    define: {
      'import.meta.env.CONFLUX_PREVIEW': JSON.stringify(previewEnabled),
    },
    base: BASE_PATH,
    plugins: [
      react(),
      tailwindcss(),
      sitemapPlugin(),
      {
        name: 'conflux-adsense',
        transformIndexHtml: {
          order: 'pre',
          handler(_html, { filename }) {
            if (!adEntries.has(path.resolve(filename))) return [];
            return [{
              tag: 'script',
              attrs: {
                async: true,
                src: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7030945622234491',
                crossorigin: 'anonymous',
              },
              injectTo: 'head',
            }];
          },
        },
      },
      {
        name: 'conflux-initial-theme',
        transformIndexHtml: {
          order: 'pre',
          handler(_html, { filename }) {
            return [
              {
                tag: 'script',
                injectTo: 'head',
                children: initialThemeScript(previewEnabled && path.resolve(filename) === editorEntry),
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
      outDir: mode === 'local-preview' ? 'dist-preview' : 'dist',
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
      environmentOptions: { jsdom: { url: 'http://localhost:3000/?backend=preview' } },
      include: ['test/**/*.test.{ts,tsx}'],
      exclude: [...configDefaults.exclude, 'test/tear/**'],
      setupFiles: ['./test/setup.ts'],
    },
  };
});
