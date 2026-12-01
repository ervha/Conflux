// 現行（Dart 版）のタイマーの進み方。突き合わせのためだけに置く（本番のコードでは使わない）。
//
// #13 とタイマーA の修正は、突き合わせが通ったコミット（PR の説明を参照）の後に入れた。
// 修正した規則は src/engine/time.ts の realTimeRules で、正しさは test/engine/time.test.ts で確かめる。
// 突き合わせでは、時間の規則だけをこの現行版に差し替え、伝播の規則・履歴・ログを比べ続ける。
import { CubeType } from '@/domain';
import { type TimeRules } from '@/engine';

export const legacyTimeRules: TimeRules = {
  timerRemainingMs: () => Infinity,
  // 現行は増加・減少とも設定秒数から始まる（タイマーA が進まない原因）
  timerInitialMs: (part) => (part.cubeType === CubeType.timerA ? part.timerSendSeconds : part.timerInitialSeconds) * 1000,
  // 現行は経過時間によらず、呼び出し1回で ±1 秒進む
  advanceTimer: (part, timerMs) => {
    const limit = (part.cubeType === CubeType.timerA ? part.timerSendSeconds : part.timerInitialSeconds) * 1000;
    if (part.cubeType === CubeType.timerB && timerMs > 0) {
      const next = timerMs - 1000;
      return { timerMs: next, expired: next <= 0 };
    }
    if (part.cubeType === CubeType.timerA && timerMs < limit) {
      const next = timerMs + 1000;
      return { timerMs: next, expired: next >= limit };
    }
    return null;
  },
  adjustTimer: (_part, timerMs, direction) => ({
    timerMs: direction === 'add' ? timerMs + 5000 : Math.max(0, timerMs - 5000),
    expired: false,
  }),
};
