import path from 'node:path';
import { defineConfig } from 'vitest/config';

/** tear の試行専用。既定の `vitest run`（npm test）には含めない。 */
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost:3000/?backend=preview' } },
    include: ['test/tear/**/*.tear.ts'],
    setupFiles: ['./test/setup.ts'],
  },
});
