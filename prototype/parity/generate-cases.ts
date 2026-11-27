// 再現できる乱数で、回路と操作列を作る。
//   node parity/generate-cases.ts [件数] [シード] [出力先]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConnectType, CubeType } from '../src/engine/constants.generated.ts';
import { ALL_CUBE_TYPES, getReceiveOptions, getSendOptions } from '../src/engine/definitions.ts';
import { createConnect, createPart, type ConnectItem, type PartItem } from '../src/engine/model.ts';
import type { Case, Op } from './shared.ts';

const [count = '40', seed = '27', out = fileURLToPath(new URL('fixtures/cases.json', import.meta.url))] =
  process.argv.slice(2);

let s = Number(seed) >>> 0;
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

/** 選択肢には出ないが、エンジンが処理する種別 */
const HIDDEN_RECEIVE_TYPES = [
  ConnectType.toggleEnable,
  ConnectType.toggleVisible,
  ConnectType.toggleTouchable,
  ConnectType.toggleAccessible,
  ConnectType.toggleOnOff,
  ConnectType.timerStartStop,
];
const LABELS = ['', '', '', '', '扉', 'リセット信号', 'Reset', '有効化の合図', '有効/無効切替'];

/** 乱数の回路だけでは起きにくい経路を通すための偏り */
type Profile = 'mixed' | 'dense' | 'logic';

function makePart(index: number, channels: number, profile: Profile = 'mixed'): PartItem {
  // 全パーツが少数のチャンネルで送受信し合うと、伝播の打ち切りが起きる
  if (profile === 'dense' && chance(0.85)) {
    const id = `p${index}`;
    return createPart({
      id,
      connects: [
        createConnect({ id: `${id}c0`, type: ConnectType.receive, channel: 1 + int(channels) }),
        createConnect({ id: `${id}c1`, type: ConnectType.send, channel: 1 + int(channels) }),
      ],
    });
  }
  if (profile === 'logic' && chance(0.5)) {
    const id = `p${index}`;
    const types: string[] = [ConnectType.receiveCond1, ConnectType.receiveCond2, ConnectType.sendLogicSatisfied];
    if (chance(0.4)) types.push(ConnectType.resetReceived);
    return createPart({
      id,
      cubeType: CubeType.logicAnd,
      connects: types.map((type, i) => createConnect({ id: `${id}c${i}`, type, channel: 1 + int(channels) })),
    });
  }
  const cubeType = pick(ALL_CUBE_TYPES);
  const connects: ConnectItem[] = [];
  const add = (type: string) =>
    connects.push(
      createConnect({ id: `p${index}c${connects.length}`, type, channel: 1 + int(channels), label: pick(LABELS) }),
    );

  // ランダムキューブは、両実装の乱数を合わせられないので送信行を1つにする
  const sendCount = cubeType === CubeType.random ? 1 : int(3);
  for (let i = 0; i < sendCount; i++) {
    add(chance(0.15) ? ConnectType.send : pick(getSendOptions(cubeType)));
  }
  if (cubeType === CubeType.random && connects.length > 1) connects.length = 1;
  const receiveCount = int(4);
  for (let i = 0; i < receiveCount; i++) {
    add(chance(0.12) ? pick(HIDDEN_RECEIVE_TYPES) : pick(getReceiveOptions(cubeType)));
  }
  for (let i = connects.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [connects[i], connects[j]] = [connects[j]!, connects[i]!];
  }

  return createPart({
    id: `p${index}`,
    cubeType,
    connects,
    description: chance(0.3) ? '説明' : '',
    delaySeconds: 1 + int(2),
    targetCount: 1 + int(3),
    timerSeconds: 1 + int(12),
    isVisible: chance(0.8),
    isTouchable: chance(0.8),
    isAccessible: chance(0.8),
    initialDisabled: chance(0.1),
  });
}

function makeOp(parts: PartItem[], channels: number): Op {
  const part = pick(parts);
  const roll = random();
  if (roll < 0.32 && part.connects.length > 0) {
    return { op: 'send', part: part.id, connect: int(part.connects.length) };
  }
  if (roll < 0.52 && part.connects.length > 0) {
    return { op: 'receive', part: part.id, connect: int(part.connects.length) };
  }
  if (roll < 0.62) return { op: 'userTrigger', part: part.id };
  if (roll < 0.9) return { op: 'step' };
  if (roll < 0.92) return { op: 'seek', index: int(110) };
  if (roll < 0.94) return { op: 'stepBack' };
  if (roll < 0.96) return { op: 'stepForward' };
  if (roll < 0.97) return { op: 'toggleMode' };
  if (roll < 0.98) return { op: 'togglePause' };
  const next = parts.filter(() => chance(0.85)).map((p) => (chance(0.3) ? { ...p, isVisible: !p.isVisible } : p));
  if (chance(0.5)) next.push(makePart(100 + int(900), channels));
  return { op: 'sync', parts: next };
}

const cases: Case[] = Array.from({ length: Number(count) }, (_, i) => {
  const profile: Profile = i % 10 === 3 ? 'dense' : i % 10 === 7 ? 'logic' : 'mixed';
  // チャンネルを少なくして、ループ・合流が起きやすくする
  const channels = profile === 'dense' ? 1 + int(2) : profile === 'logic' ? 1 + int(3) : 1 + int(7);
  const length = profile === 'dense' ? 6 + int(3) : 2 + int(10);
  const parts = Array.from({ length }, (_, j) => makePart(j, channels, profile));
  const ops: Op[] = Array.from({ length: 30 }, () => makeOp(parts, channels));
  return { name: `case-${seed}-${i}`, parts, ops };
});

writeFileSync(out, JSON.stringify(cases));
console.log(`${cases.length} cases -> ${out}`);
