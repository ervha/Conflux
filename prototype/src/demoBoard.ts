// 盤面表現の確認用: 複数端子、自己ループ、同じ側の曲線、左右反転、ワイヤレス、未接続。
import { ConnectType as T, CubeType as C } from './engine/constants.generated.ts';
import { createConnect, createPart, type PartItem } from './engine/model.ts';

type Row = [type: string, channel: number, label?: string];
const p = (id: string, partName: string, cubeType: string, x: number, y: number, rows: Row[], extra: Partial<PartItem> = {}) =>
  createPart({
    id,
    partName,
    cubeType,
    x,
    y,
    connects: rows.map(([type, channel, label], i) => createConnect({ id: `${id}c${i}`, type, channel, label })),
    ...extra,
  });

export const demoBoard: PartItem[] = [
  p('button', '開始スイッチ', C.buttonOrSwitch, 0, 40, [[T.sendOn, 1, '扉を開く'], [T.sendOff, 2], [T.receive, 7, '戻り（左右反転）']]),
  p('random', 'ランダム分岐', C.random, 420, 0, [[T.receive, 1], [T.sendRandom, 3], [T.sendRandom, 4], [T.sendRandom, 5]]),
  p('and', '混合', C.logicAnd, 860, 60, [[T.receiveCond1, 3], [T.receiveCond2, 4], [T.sendLogicSatisfied, 6], [T.resetReceived, 20, 'リセット']]),
  p('counter', 'カウンター', C.counter, 860, 440, [[T.incrementCount, 5], [T.sendCountReached, 7], [T.resetCount, 20]]),
  p('delay', '下の段（同じ側の曲線）', C.delay, 900, 800, [[T.receive, 6], [T.sendDelayElapsed, 8]], { delaySeconds: 2 }),
  p('self', '自己ループ', C.commonOther, 1320, 760, [[T.receive, 8], [T.receive, 9, '自分から'], [T.send, 9]]),
  p('reset', '一括リセット', C.buttonOrSwitch, 0, 560, [[T.sendOn, 20]], { description: 'CH 020 はワイヤレス。行を押すと線が出る' }),
  p('timer', 'タイマー（減少）', C.timerB, 420, 600, [[T.timerStart, 2], [T.sendTimerExpire, 11], [T.timerReset, 20]], { timerSeconds: 8 }),
  p('lamp', '演出', C.textEffect, 420, 1000, [[T.receive, 11], [T.sendEffectEnd, 12]]),
];
