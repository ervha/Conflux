// 現行の Dart エンジンが出した結果（parity/fixtures/dart-traces.json.gz）と、TS エンジンの結果を突き合わせる。
// PARITY_CASES / PARITY_OUT を指定すると、別の（大きい）ケース集で確認できる。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { runCase, type Case } from '../parity/shared.ts';

const fixture = (name: string) => fileURLToPath(new URL(`../parity/fixtures/${name}`, import.meta.url));
const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;

const cases = read<Case[]>(process.env.PARITY_CASES ?? fixture('cases.json'));
const tracesPath = process.env.PARITY_OUT ?? fixture('dart-traces.json.gz');
const tracesBytes = readFileSync(tracesPath);
const traces = JSON.parse(
  (tracesPath.endsWith('.gz') ? gunzipSync(tracesBytes) : tracesBytes).toString('utf8'),
) as ReturnType<typeof runCase>[];

describe('現行 Dart エンジンとの突き合わせ', () => {
  it(`${cases.length} ケースで、全ステップの状態・ログ・履歴が一致する`, () => {
    expect(traces).toHaveLength(cases.length);
    cases.forEach((testCase, i) => {
      const actual = JSON.parse(JSON.stringify(runCase(testCase))) as ReturnType<typeof runCase>;
      const expected = traces[i]!;
      actual.steps.forEach((step, j) => {
        expect(step, `${testCase.name} step ${j} ${testCase.ops[j]!.op}`).toEqual(expected.steps[j]);
      });
      expect(actual.history, `${testCase.name} history`).toEqual(expected.history);
    });
  }, 120_000);
});
