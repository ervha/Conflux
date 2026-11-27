// 自動整列の比較に使う回路を作る（現行の PartItem.fromJson が読める形）。
//   node test/layout/generate-cases.ts   （app/ で実行）
// 出力: test/layout/fixtures/layout-cases.json
// Dart の座標は、リポジトリ直下で次を実行して書き出す（fixtures/README.md）。
//   flutter test prototype/parity/export_dart_layout_test.dart
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

interface Connect {
  id: string;
  type: string;
  label: string;
  channelNumber: string;
}
interface LegacyPart {
  id: string;
  partName: string;
  cubeType: string;
  description: string;
  connects: Connect[];
}
interface LayoutCase {
  name: string;
  parts: LegacyPart[];
}

const here = import.meta.dirname;
let s = 41;
const random = () => {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (bound: number) => Math.floor(random() * bound);
const pick = <T>(list: readonly T[]) => list[int(list.length)]!;
const chance = (p: number) => random() < p;

const CUBES = ['ボタンやスイッチ', '共通/その他', '混合キューブ', 'カウントアップキューブ', 'ディレイキューブ', 'タイマーキューブB (減少)'];
const SENDS = ['send', 'send_on', 'send_off', 'send_delay_elapsed', 'send_count_reached'];
const RECEIVES = ['receive', 'enable', 'disable', 'show', 'hide', 'receive_cond1', 'receive_cond2', 'increment_count'];
const RESETS = ['reset_received', 'timer_reset', 'reset_count'];
const COLORS = ['赤', '青', '緑', '黄', ''];
const SUFFIXES = ['_T', '_F', '_切替', 'スイッチ', '判定', 'タイマー', '_リセット', '-A', ':扉', ''];
const WORDS = ['扉', '演出', 'ギミック', '2F', 'STAGE', '宝箱', 'リセット', '床'];

function name(i: number): string {
  const color = pick(COLORS);
  if (color === '') return `${pick(WORDS)}${chance(0.5) ? i : ''}${pick(SUFFIXES)}`;
  return `${color}${1 + int(4)}${pick(SUFFIXES)}`;
}

function namedCase(index: number, count = 6 + int(25)): LayoutCase {
  const channels = 2 + int(count);
  const broadcast = 1 + int(channels);
  const parts: LegacyPart[] = Array.from({ length: count }, (_, i) => {
    const id = `n${i}`;
    const connects: Connect[] = [];
    const add = (type: string, channel: number, label = '') =>
      connects.push({ id: `${id}c${connects.length}`, type, label, channelNumber: String(channel) });
    for (let k = int(3); k > 0; k--) add(pick(SENDS), 1 + int(channels));
    for (let k = int(3); k > 0; k--) add(pick(RECEIVES), chance(0.2) ? broadcast : 1 + int(channels));
    if (chance(0.15)) add(pick(RESETS), 1 + int(channels));
    if (chance(0.1)) add('receive', 1 + int(channels), 'リセット信号');
    return { id, partName: name(i), cubeType: pick(CUBES), description: chance(0.3) ? '説明' : '', connects };
  });
  return { name: `named-${index}`, parts };
}

const p = (id: string, partName: string, connects: [string, number, string?][], description = ''): LegacyPart => ({
  id,
  partName,
  cubeType: '共通/その他',
  description,
  connects: connects.map(([type, ch, label = ''], i) => ({ id: `${id}c${i}`, type, label, channelNumber: String(ch) })),
});

const handMade: LayoutCase[] = [
  { name: 'single', parts: [p('a', 'ひとつ', [['send', 1]])] },
  { name: 'isolated-only', parts: [p('a', 'A', []), p('b', 'B', [], '説明'), p('c', 'C', [['receive', 3]])] },
  {
    name: 'chain',
    parts: [p('a', '開始', [['send', 1]]), p('b', '中継', [['receive', 1], ['send', 2]]), p('c', '扉', [['show', 2]])],
  },
  {
    name: 'cycle-without-root',
    parts: [p('a', 'A', [['receive', 1], ['send', 2]]), p('b', 'B', [['receive', 2], ['send', 3]]), p('c', 'C', [['receive', 3], ['send', 1]])],
  },
  {
    name: 'branches-and-pairs',
    parts: [
      p('start', '開始スイッチ', [['send_on', 1], ['send_off', 9]]),
      p('r1t', '赤1_T', [['receive', 1], ['send', 2]]),
      p('r1f', '赤1_F', [['receive', 1], ['send', 3]]),
      p('b2', '青2_切替', [['receive', 2], ['send', 4]]),
      p('b3', '青3', [['receive', 3], ['send', 4]]),
      p('goal', '演出_ゴール', [['receive', 4]], 'クリア演出'),
      p('reset', 'リセット', [['send', 9]]),
      p('w1', '赤1_表示', [['hide', 9]]),
      p('w2', '青2_表示', [['hide', 9]]),
      p('w3', '青3_表示', [['hide', 9]]),
      p('w4', '演出_表示', [['reset_received', 9]]),
    ],
  },
];

const parity = JSON.parse(readFileSync(path.join(here, '../parity/fixtures/cases.json'), 'utf8')) as LayoutCase[];
const cases: LayoutCase[] = [
  ...handMade,
  // 突き合わせの 40 回路の初期の配置（整列に使う項目だけを残す）
  ...parity.map((c) => ({
    name: c.name,
    parts: c.parts.map(({ id, partName, cubeType, description, connects }) => ({
      id,
      partName,
      cubeType,
      description,
      connects: connects.map(({ id, type, label, channelNumber }) => ({ id, type, label, channelNumber })),
    })),
  })),
  ...Array.from({ length: 20 }, (_, i) => namedCase(i)),
  // 並べ替えの対象が 34 件以上になる大きな回路（Dart の List.sort が quicksort に切り替わる）
  namedCase(20, 120),
  namedCase(21, 300),
];
const out = path.join(here, 'fixtures/layout-cases.json');
writeFileSync(out, JSON.stringify(cases));
console.log(`${cases.length} cases -> ${out}`);
