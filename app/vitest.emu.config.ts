import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    'import.meta.env.CONFLUX_PREVIEW': JSON.stringify(true),
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/emu/**/*.emu.ts', 'mcp-server/test/**/*.emu.ts'],
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
