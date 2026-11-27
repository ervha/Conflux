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

export interface TimerAdvance {
  readonly timerMs: number;
  readonly expired: boolean;
}

export interface TimeRules {
  /** タイマーの開始前、リセット後、シミュレーション開始時の値（ミリ秒）。 */
  readonly timerInitialMs: (part: TimerPart) => number;
  /** 動いているタイマーを dtMs 進める。進まないときは null（状態を変えない）。 */
  readonly advanceTimer: (part: TimerPart, timerMs: number, dtMs: number) => TimerAdvance | null;
  /**
   * 「秒数加算」「秒数減算」で増減する量（ミリ秒）。現行は 5 秒固定。
   * 正しい値はゲーム仕様のため要判断 J9。設定項目にするときは、この値を差し替える。
   */
  readonly timerAdjustMs: number;
}

/** 現行の加算・減算の秒数。 */
export const TIMER_ADJUST_SECONDS = 5;

/**
 * 実時間の規則。
 * - タイマーA（増加）は 0 から始まり、設定秒数に達したら満了する（現行は設定秒数から始まり進まなかった）。
 * - タイマーB（減少）は設定秒数から始まり、0 に達したら満了する。
 * - どちらも、すでに終点にあるときは進まず、満了もしない（現行の「上限未満なら加算」「0 より大きければ減算」と同じ）。
 */
export const realTimeRules: TimeRules = {
  timerInitialMs: (part) => (part.cubeType === CubeType.timerA ? 0 : part.timerSeconds * 1000),
  advanceTimer: (part, timerMs, dtMs) => {
    if (part.cubeType === CubeType.timerA) {
      const limit = part.timerSeconds * 1000;
      if (timerMs >= limit) return null;
      const next = Math.min(limit, timerMs + dtMs);
      return { timerMs: next, expired: next >= limit };
    }
    if (timerMs <= 0) return null;
    const next = Math.max(0, timerMs - dtMs);
    return { timerMs: next, expired: next <= 0 };
  },
  timerAdjustMs: TIMER_ADJUST_SECONDS * 1000,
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
