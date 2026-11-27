// 計測用の回路。乱数を使わず、同じ件数なら同じ内容になる。
import { emptyState, type ConnectRow, type Part, type SpaceState } from './model.ts';

const CUBES = ['ボタンキューブ', 'ディレイキューブ', 'カウンターキューブ', 'テキスト演出キューブ', '共通/その他'];

export function makePart(i: number, rowCount = 1 + (i % 4)): Part {
  const id = `part_${String(i).padStart(5, '0')}-0000-4000-8000-000000000000`;
  const connects: Record<string, ConnectRow> = {};
  for (let r = 0; r < rowCount; r++) {
    connects[`conn_${String(i).padStart(5, '0')}_${r}`] = {
      type: r === 0 ? 'send' : 'receive_basic',
      label: r === 0 ? '開始' : `受信${r}`,
      channel: ((i + r) % 999) + 1,
      order: (r + 1) * 1000,
    };
  }
  return {
    id,
    order: (i + 1) * 1000,
    name: `仕掛け${i + 1}_赤`,
    cubeType: CUBES[i % CUBES.length]!,
    tags: i % 3 === 0 ? { 一階: true } : {},
    description: i % 5 === 0 ? 'スタート地点の近くに置く' : '',
    delaySeconds: 1,
    targetCount: 2,
    timerSeconds: 10,
    timerSendSeconds: 0,
    textEffect: 'GOAL',
    soundEffect: '正解',
    teleportNum: 1,
    mineDirection: '移動しない',
    mineReturnTime: 3,
    mineDistance: 5,
    actionType: '設定しない',
    isVisible: true,
    isTouchable: true,
    isAccessible: true,
    initialDisabled: false,
    x: 120 + (i % 10) * 350,
    y: 120 + Math.floor(i / 10) * 240,
    connects,
  };
}

export function makeBoard(count: number, memoCount = 20, name = 'スペース1'): SpaceState {
  const state = emptyState(name);
  for (let i = 0; i < count; i++) {
    const part = makePart(i);
    state.parts.set(part.id, part);
  }
  for (let i = 0; i < Math.min(memoCount, count); i++) state.memos[String(i + 1)] = `用途メモ ${i + 1}`;
  return state;
}
