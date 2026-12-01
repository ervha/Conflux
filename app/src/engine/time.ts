// 時間の規則（#13、評価ドキュメント P03・5.1 #6）。
//
// エンジンの時計は整数ミリ秒。呼び出し側は、実際に経過した時間（倍速なら倍率をかけたもの）を
// tick に渡す。ディレイとタイマーは同じ単位で、同じ経過時間から進む。
//
// タイマーの進み方は TimeRules にまとめ、Environment から差し替えられるようにしている。
// 現行（Dart 版）の進み方は、突き合わせのためにテスト側（test/parity/legacyTime.ts）にだけ置く。
import { CubeType, type Part } from '@/domain';

export type TimerPart = Extract<Part, { cubeType: 'timer_a' | 'timer_b' }>;

export function isTimerPart(part: Part): part is TimerPart {
  return part.cubeType === CubeType.timerA || part.cubeType === CubeType.timerB;
}

/** 1ステップ実行（stepSignal）で、待機中のディレイがないときに進める時間。現行の 0.1 秒と同じ。 */
export const STEP_MS = 100;

/** 1ホップの配送にかかるシミュレーション時間。仮置きの値で、最終判断は実機確認の後に行う。 */
export const PROPAGATION_ROUND_MS = 200;

export interface TimerAdvance {
  readonly timerMs: number;
  readonly expired: boolean;
}

export interface TimeRules {
  /** タイマーの開始前、リセット後、シミュレーション開始時の値（ミリ秒）。 */
  readonly timerInitialMs: (part: TimerPart) => number;
  /** 満了までの時間。すでに終点にある場合は Infinity。 */
  readonly timerRemainingMs: (part: TimerPart, timerMs: number) => number;
  /** 動いているタイマーを dtMs 進める。進まないときは null（状態を変えない）。 */
  readonly advanceTimer: (part: TimerPart, timerMs: number, dtMs: number) => TimerAdvance | null;
  /** 「秒数加算」「秒数減算」を現在値に適用する。 */
  readonly adjustTimer: (part: TimerPart, timerMs: number, direction: 'add' | 'subtract') => TimerAdvance;
}

/**
 * 実時間の規則。
 * - タイマーA（増加）は 0 から始まり、設定秒数に達したら満了する（現行は設定秒数から始まり進まなかった）。
 * - タイマーB（減少）は設定秒数から始まり、0 に達したら満了する。
 * - どちらも、すでに終点にあるときは進まず、満了もしない（現行の「上限未満なら加算」「0 より大きければ減算」と同じ）。
 */
export const realTimeRules: TimeRules = {
  timerInitialMs: (part) => (part.cubeType === CubeType.timerA ? 0 : part.timerInitialSeconds * 1000),
  timerRemainingMs: (part, timerMs) => {
    const remaining = part.cubeType === CubeType.timerA ? part.timerSendSeconds * 1000 - timerMs : timerMs;
    return remaining > 0 ? remaining : Infinity;
  },
  advanceTimer: (part, timerMs, dtMs) => {
    if (part.cubeType === CubeType.timerA) {
      const limit = part.timerSendSeconds * 1000;
      if (timerMs >= limit) return null;
      const next = Math.min(limit, timerMs + dtMs);
      return { timerMs: next, expired: next >= limit };
    }
    if (timerMs <= 0) return null;
    const next = Math.max(0, timerMs - dtMs);
    return { timerMs: next, expired: next <= 0 };
  },
  adjustTimer: (part, timerMs, direction) => {
    if (direction === 'add') {
      const next = timerMs + part.timerAddSeconds * 1000;
      if (part.cubeType === CubeType.timerA) {
        const limit = part.timerSendSeconds * 1000;
        return { timerMs: Math.min(limit, next), expired: timerMs < limit && next >= limit };
      }
      return { timerMs: next, expired: false };
    }
    const next = Math.max(0, timerMs - part.timerSubSeconds * 1000);
    return { timerMs: next, expired: part.cubeType === CubeType.timerB && timerMs > 0 && next === 0 };
  },
};

/** 画面に出す秒数。増加は経過した秒（切り捨て）、減少は残りの秒（切り上げ）。 */
export function displayTimerSeconds(part: TimerPart, timerMs: number): number {
  return part.cubeType === CubeType.timerA ? Math.floor(timerMs / 1000) : Math.ceil(timerMs / 1000);
}

/** 経過時間として受け付けるか。整数ミリ秒の時計なので、0 以上の整数だけを受け付ける。 */
export function assertDuration(dtMs: number): void {
  if (!Number.isSafeInteger(dtMs) || dtMs < 0) {
    throw new RangeError(`経過時間は 0 以上の整数ミリ秒で指定してください: ${dtMs}`);
  }
}
