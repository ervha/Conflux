import { defineConfig } from 'vitest/config';

// エミュレータが必要なテストは *.emu.ts にする。
// prototype/ の `vitest run`（試作A）が既定の名前規則で拾わないようにするため。
export default defineConfig({
  test: {
    include: ['test/**/*.emu.ts'],
    environment: 'node',
    // 1つのエミュレータを共有するので、ファイルは直列に実行する。
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
