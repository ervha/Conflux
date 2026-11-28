import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  resolve: { alias: { '@': resolve(import.meta.dirname, '../src') } },
  build: {
    ssr: resolve(import.meta.dirname, 'stdio.ts'),
    outDir: 'mcp/dist',
    target: 'node24',
  },
});
