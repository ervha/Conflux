// 時間の仕様（#13、評価ドキュメント P03・5.1 #6）。時計を固定して、経過時間ごとの値を確かめる。
// 現行（Dart 版）の挙動との違いは、各テストのコメントに書く。
import { describe, expect, it } from 'vitest';
import { ConnectType, CubeType, type Part } from '@/domain';
import { displayTimerSeconds, isTimerPart, PROPAGATION_ROUND_MS as ROUND, STEP_MS } from '@/engine';
import { conn, part, Sim } from './helpers';

/** CH1 で開始、CH3 でリセット、CH4 で加算、CH5 で減算し、満了で CH2 へ送るタイマー */
const timer = (
  cubeType: 'timer_a' | 'timer_b',
  seconds: number,
  timerAddSeconds = 5,
  timerSubSeconds = 5,
): Part =>
  part(
    'timer',
    [
      conn('start', ConnectType.timerStart, 1),
      conn('reset', ConnectType.timerReset, 3),
      conn('add', ConnectType.timerAdd, 4),
      conn('sub', ConnectType.timerSub, 5),
      conn('expire', ConnectType.sendTimerExpire, 2),
    ],
    cubeType === CubeType.timerA
      ? { cubeType, timerSendSeconds: seconds, timerAddSeconds, timerSubSeconds }
      : { cubeType, timerInitialSeconds: seconds, timerAddSeconds, timerSubSeconds },
  );

const circuit = (main: Part) => [
  part('start', [conn('s', ConnectType.sendActionInteract, 1)]),
  main,
  part('sink', [conn('r', ConnectType.show, 2)]),
  part('reset', [conn('s', ConnectType.sendActionInteract, 3)]),
  part('add', [conn('s', ConnectType.sendActionInteract, 4)]),
  part('sub', [conn('s', ConnectType.sendActionInteract, 5)]),
];

const timerPart = (sim: Sim) => {
  const p = sim.circuit.partById.get('timer')!;
  if (!isTimerPart(p)) throw new Error('not a timer');
  return p;
};
const shown = (sim: Sim) => displayTimerSeconds(timerPart(sim), sim.node('timer').timerMs);

/** 100ms の tick を n 回進め、タイマーが満了した tick の番号（1 始まり）を返す */
function runTicks(sim: Sim, n: number, dtMs = STEP_MS): number[] {
  const hits: number[] = [];
  for (let i = 1; i <= n; i++) {
    const result = sim.tick(dtMs);
    if (result.events.some((event) => event.fromPartId === 'timer' && event.signalType === ConnectType.sendTimerExpire)) hits.push(i);
  }
  return hits;
}

describe('タイマーB（減少）', () => {
  it('5秒・1倍速: 設定秒数から減り、ちょうど 5 秒（100ms の tick 50回）で満了する', () => {
    // 現行は tick 1回で 1 秒減るため、5 回（0.5 秒）で満了していた（実時間の約10倍の速さ）
    const sim = new Sim(circuit(timer(CubeType.timerB, 5)));
    expect(sim.node('timer').timerMs).toBe(5000);
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(sim.node('timer').isTimerRunning).toBe(true);

    const seconds: number[] = [];
    const hits: number[] = [];
    for (let i = 1; i <= 60; i++) {
      const result = sim.tick(STEP_MS);
      if (result.events.some((event) => event.fromPartId === 'timer' && event.signalType === ConnectType.sendTimerExpire)) hits.push(i);
      if (i % 10 === 0) seconds.push(shown(sim));
    }
    expect(hits).toEqual([50]);
    expect(seconds).toEqual([4, 3, 2, 1, 0, 0]);
    expect(sim.node('timer')).toMatchObject({ timerMs: 0, isTimerRunning: false });
  });

  it('残り秒数の表示は切り上げ（4.9 秒は 5、0.1 秒は 1）', () => {
    const sim = new Sim(circuit(timer(CubeType.timerB, 5)));
    sim.send('start', 0);
    sim.tick(ROUND);
    sim.tick(100);
    expect(shown(sim)).toBe(5);
    sim.tick(4800);
    expect(shown(sim)).toBe(1);
  });
});

describe('タイマーA（増加）', () => {
  it('0 から始まり、設定秒数に達したら満了する', () => {
    // 現行は設定秒数から始まり「上限未満なら加算」なので、開始しても進まず満了しなかった
    const sim = new Sim(circuit(timer(CubeType.timerA, 5)));
    expect(sim.node('timer').timerMs).toBe(0);
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(runTicks(sim, 49)).toEqual([]);
    expect(sim.node('timer').timerMs).toBe(4900);
    expect(shown(sim)).toBe(4);
    expect(runTicks(sim, 1)).toEqual([1]);
    expect(sim.node('timer')).toMatchObject({ timerMs: 5000, isTimerRunning: false });
    expect(shown(sim)).toBe(5);
  });

  it('満了した後に開始しても、リセットするまで進まず、もう一度は満了しない', () => {
    const sim = new Sim(circuit(timer(CubeType.timerA, 1)));
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(runTicks(sim, 10)).toEqual([10]);
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(runTicks(sim, 20)).toEqual([]);
    sim.send('reset', 0);
    sim.tick(ROUND);
    expect(sim.node('timer')).toMatchObject({ timerMs: 0, isTimerRunning: false });
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(runTicks(sim, 10)).toEqual([10]);
  });
});

describe('速度と経過時間', () => {
  it('2倍速は tick に 2 倍の経過時間を渡す（200ms × 25 回で 5 秒）', () => {
    const sim = new Sim(circuit(timer(CubeType.timerB, 5)));
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(runTicks(sim, 30, 200)).toEqual([25]);
  });

  it('大きな経過時間を1回で渡しても、終点で止まり、満了は1回', () => {
    const sim = new Sim(circuit(timer(CubeType.timerA, 3)));
    sim.send('start', 0);
    sim.tick(ROUND);
    expect(runTicks(sim, 1, 60_000)).toEqual([1]);
    expect(sim.node('timer').timerMs).toBe(3000);
  });

  it('経過時間は 0 以上の整数ミリ秒だけを受け付ける', () => {
    const sim = new Sim(circuit(timer(CubeType.timerB, 5)));
    expect(() => sim.tick(0.1)).toThrow(RangeError);
    expect(() => sim.tick(-1)).toThrow(RangeError);
    expect(() => sim.tick(Number.NaN)).toThrow(RangeError);
    expect(sim.tick(0).state).toBe(sim.state);
  });

  it('1ステップ実行は、待機中のディレイがなければ 100ms 進める', () => {
    const sim = new Sim(circuit(timer(CubeType.timerB, 5)));
    sim.send('start', 0);
    sim.tick(ROUND);
    sim.step();
    expect(sim.node('timer').timerMs).toBe(4900);
  });
});

describe('ディレイ', () => {
  const delayCircuit = (delaySeconds: number) => [
    part('start', [conn('s', ConnectType.sendActionInteract, 1)]),
    part('delay', [conn('r', ConnectType.receiveDelay, 1), conn('s', ConnectType.sendDelayElapsed, 2)], {
      cubeType: CubeType.delay,
      delaySeconds,
    }),
    part('sink', [conn('r', ConnectType.show, 2)]),
  ];

  it('1秒のディレイは受信からちょうど1秒で明け、さらに1ラウンド後に次の受信先へ届く', () => {
    // 現行は 0.1 を浮動小数点で足すため、10回では 1.0 に届かず 11回かかった
    const sim = new Sim(delayCircuit(1));
    sim.send('start', 0);
    sim.tick(ROUND);
    sim.tick(999);
    expect(sim.node('delay').isDelayPending).toBe(true);
    sim.tick(1);
    expect(sim.node('delay').isDelayPending).toBe(false);
    sim.tick(ROUND - 1);
    expect(sim.receivedCount('sink')).toBe(0);
    sim.tick(1);
    expect(sim.receivedCount('sink')).toBe(1);
  });

  it('ディレイとタイマーは同じ経過時間で進む（2秒のディレイと 2秒のタイマーBは同じ tick で明ける）', () => {
    // CH1 の送信で、ディレイとタイマーを同時に始める。満了の送信は別のチャンネルで受ける
    const sim = new Sim([
      ...delayCircuit(2),
      part('timer', [conn('start', ConnectType.timerStart, 1), conn('expire', ConnectType.sendTimerExpire, 9)], {
        cubeType: CubeType.timerB,
        timerInitialSeconds: 2,
      }),
      part('timerSink', [conn('r', ConnectType.show, 9)]),
    ]);
    sim.send('start', 0);
    sim.tick(ROUND);
    const hits: [number, number][] = [];
    for (let i = 1; i <= 25; i++) {
      sim.tick(STEP_MS);
      hits.push([sim.receivedCount('sink'), sim.receivedCount('timerSink')]);
    }
    // 開始の配送に ROUND、満了まで 2000ms、満了の送信の配送に ROUND かかる
    const expectedTick = Math.ceil(20 + ROUND / STEP_MS);
    expect(hits.findIndex(([d]) => d > 0) + 1).toBe(expectedTick);
    expect(hits.findIndex(([, t]) => t > 0) + 1).toBe(expectedTick);
  });
});

describe('加算・減算とリセット', () => {
  it('B は設定した秒数で加算・減算し、0 に達すると一度だけ送信する', () => {
    const sim = new Sim(circuit(timer(CubeType.timerB, 10, 3, 8)));
    sim.receive('timer', 0);
    sim.receive('timer', 2);
    expect(sim.node('timer').timerMs).toBe(13_000);
    sim.receive('timer', 3);
    expect(sim.node('timer').timerMs).toBe(5000);
    expect(sim.receivedCount('sink')).toBe(0);
    sim.receive('timer', 3);
    expect(sim.node('timer')).toMatchObject({ timerMs: 0, isTimerRunning: false });
    sim.receive('timer', 3);
    sim.tick(ROUND);
    expect(sim.receivedCount('sink')).toBe(1);
  });

  it('A は設定した秒数で加算し、送信しきい値に達すると停止して送信する', () => {
    const sim = new Sim(circuit(timer(CubeType.timerA, 5, 3, 2)));
    sim.receive('timer', 0);
    sim.receive('timer', 2);
    expect(sim.node('timer').timerMs).toBe(3000);
    sim.receive('timer', 3);
    expect(sim.node('timer').timerMs).toBe(1000);
    sim.tick(2000);
    sim.receive('timer', 2);
    expect(sim.node('timer')).toMatchObject({ timerMs: 5000, isTimerRunning: false });
    sim.receive('timer', 2);
    sim.tick(ROUND);
    expect(sim.receivedCount('sink')).toBe(1);
  });

  it('リセットは開始前の値に戻して止める（A は 0、B は設定秒数）', () => {
    for (const [cube, initial] of [
      [CubeType.timerA, 0],
      [CubeType.timerB, 4000],
    ] as const) {
      const sim = new Sim(circuit(timer(cube, 4)));
      sim.receive('timer', 0);
      runTicks(sim, 7);
      sim.receive('timer', 1);
      expect(sim.node('timer')).toMatchObject({ timerMs: initial, isTimerRunning: false });
    }
  });
});
