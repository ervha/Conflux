// エンジンがログと演出メッセージに出す表示名。保存する値は内部 ID で、表示のときだけ名前に直す。
import { type Part, SOUND_EFFECTS_A, SOUND_EFFECTS_B, TEXT_EFFECTS } from '@/domain';

/** テキスト演出キューブの演出名。それ以外は null。 */
export function textEffectLabel(part: Part): string | null {
  return part.cubeType === 'text_effect' ? TEXT_EFFECTS[part.textEffect] : null;
}

/** サウンドキューブの SE 名。それ以外は null。 */
export function soundEffectLabel(part: Part): string | null {
  if (part.cubeType === 'sound_a') return SOUND_EFFECTS_A[part.soundEffect];
  if (part.cubeType === 'sound_b') return SOUND_EFFECTS_B[part.soundEffect];
  return null;
}
