// @vitest-environment node
// 現行の Dart エンジンが出した結果（fixtures/dart-traces.json.gz）と、app のエンジンの結果を突き合わせる。
// 回路と期待値は prototype/parity/ で作ったもの（fixtures/README.md）。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { REMOVED_CONNECT_TYPES } from '../removedConnectTypes';
import type { LegacyCase } from './legacy';
import { DELAY_FIELD, normalize, runCase, type Trace } from './runCase';

const fixture = (name: string) => path.join(import.meta.dirname, 'fixtures', name);

const cases = JSON.parse(readFileSync(fixture('cases.json'), 'utf8')) as LegacyCase[];
const traces = JSON.parse(gunzipSync(readFileSync(fixture('dart-traces.json.gz'))).toString('utf8')) as Trace[];
const specTraces = JSON.parse(gunzipSync(readFileSync(fixture('spec-traces.json.gz'))).toString('utf8')) as Trace[];
const explicitReceiveTrace = JSON.parse(gunzipSync(readFileSync(fixture('spec-155-case-27-22.json.gz'))).toString('utf8')) as Trace;
const specByName = new Map(specTraces.map((trace) => [trace.name, trace]));

const compatibleCases = cases
  .map((testCase, index) => ({ testCase, index }))
  .filter(({ testCase }) => {
    const parts = [...testCase.parts, ...testCase.ops.flatMap((op) => op.op === 'sync' ? op.parts : [])];
    return parts.every((part) => part.connects.every((row) => !REMOVED_CONNECT_TYPES.includes(row.type)));
  });

describe('現行 Dart エンジンとの突き合わせ（対応する4回路）', () => {
  it('回路と期待値の件数がそろっている', () => {
    expect(cases).toHaveLength(40);
    expect(traces).toHaveLength(cases.length);
    expect(specByName.size).toBe(23);
    expect(compatibleCases.some(({ testCase }) => testCase.name === explicitReceiveTrace.name)).toBe(true);
    expect(specTraces.every((trace) => cases.some((c) => c.name === trace.name))).toBe(true);
    expect(compatibleCases).toHaveLength(4);
  });

  it.each(compatibleCases.map(({ testCase, index }) => [testCase.name, testCase, index] as const))('%s: 全ステップの状態・ログ・履歴が一致する', (_, testCase, index) => {
    const run = runCase(testCase);
    // Map の順序や undefined の扱いを JSON と同じにそろえる
    const actual = normalize(JSON.parse(JSON.stringify(run.trace)) as Trace, run);
    const historical = specByName.get(testCase.name) ?? traces[index]!;
    const expected = normalize(testCase.name === explicitReceiveTrace.name ? explicitReceiveTrace : historical, run);
    expect(actual.steps).toHaveLength(expected.steps.length);
    actual.steps.forEach((step, j) => {
      expect(step, `step ${j} ${testCase.ops[j]!.op}`).toEqual(expected.steps[j]);
    });
    expect(actual.history).toEqual(expected.history);
  });

  it('ディレイの経過時間は、どの回路でも 0 のまま（ディレイの時間の仕様は突き合わせに含まれない）', () => {
    // 操作列は stepSignal だけで時間を進め、stepSignal は待機中のディレイを経過時間によらず明ける。
    // そのため #13 のディレイの変更（浮動小数点の秒から整数ミリ秒）は、突き合わせの結果に影響しない。
    const allNodes = traces.flatMap((t) => [...t.steps.map((s) => s.nodes), ...t.history]);
    const values = new Set(allNodes.flatMap((nodes) => Object.values(nodes).map((v) => v[DELAY_FIELD])));
    expect(values).toEqual(new Set([0]));
  });

  it('期待値を直すのは、種別に合わない SE（サウンドキューブB の「正解」）だけ', () => {
    const replaced = compatibleCases.flatMap(({ testCase }) => {
      const run = runCase(testCase);
      return run.replacements.map((r) => [run.partsById.get(r.partId)?.cubeType, r.from, r.to]);
    });
    expect(replaced.length).toBeGreaterThan(0);
    expect(new Set(replaced.map((r) => r.join('|')))).toEqual(new Set(['sound_b|正解|歓声']));
  });
});
