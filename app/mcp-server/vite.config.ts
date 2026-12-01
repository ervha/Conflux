import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  resolve: { alias: { '@': resolve(import.meta.dirname, '../src') } },
  ssr: { external: ['firebase-admin/app', 'firebase-admin/auth', 'firebase-admin/firestore', 'jose'], noExternal: ['zod'] },
  build: {
    ssr: resolve(import.meta.dirname, 'src/main.ts'),
    outDir: 'mcp-server/dist',
    target: 'node24',
  },
});
