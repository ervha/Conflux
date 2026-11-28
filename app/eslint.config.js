import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['dist', 'mcp/dist', 'coverage', 'test/g1/dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: [
      'vitest.emu.config.ts',
      'test/emu/**/*.ts',
      'mcp/**/*.ts',
      'test/g1/run.ts',
      'test/g1/chrome.ts',
      'test/g1/cutProxy.ts',
      'test/g1/vite.config.ts',
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // shadcn/ui が生成するコンポーネントは variants も一緒に export する
    files: ['src/components/ui/**/*.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
]);
