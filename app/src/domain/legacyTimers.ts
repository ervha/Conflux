import { CubeType } from './cubeTypes';
import { defaultCubeParams } from './schema';

/** 保存時に使われていた共通の秒数を、種別ごとの設定に引き継ぐ。 */
export function upgradeLegacyTimer(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || !('timerSeconds' in input) || !('cubeType' in input)) {
    return input;
  }
  const { timerSeconds, ...part } = input;
  switch (input.cubeType) {
    case CubeType.timerA:
      return { ...part, ...defaultCubeParams(CubeType.timerA), timerSendSeconds: timerSeconds };
    case CubeType.timerB:
      return { ...part, ...defaultCubeParams(CubeType.timerB), timerInitialSeconds: timerSeconds };
    default:
      return input;
  }
}
