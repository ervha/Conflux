import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// g0/ だけをビルドし、g0/dist/ に出す。run.ts がこれを配信する。
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022', minify: false },
  logLevel: 'warn',
});
