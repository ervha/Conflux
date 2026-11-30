import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// 公開先のベースパス。専用ドメイン（conflux.reiun.com）のルートから配信する。
const BASE_PATH = '/';

export default defineConfig({
  base: BASE_PATH,
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        parts: path.resolve(import.meta.dirname, 'parts/index.html'),
        help: path.resolve(import.meta.dirname, 'help/index.html'),
        changelog: path.resolve(import.meta.dirname, 'changelog/index.html'),
        research: path.resolve(import.meta.dirname, 'research/index.html'),
      },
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
