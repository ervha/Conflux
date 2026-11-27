// lib/core/utils/validation_utils.dart の validatePart の移植。
import { getLabel, getMaxSendLimit, isSendType } from './definitions.ts';
import { ConnectType, CubeType } from './constants.generated.ts';
import { channelOf, type ConnectItem } from './model.ts';

export function validatePart(input: {
  partName: string;
  cubeType: string;
  connects: readonly ConnectItem[];
}): string[] {
  const { partName, cubeType, connects } = input;
  const errors: string[] = [];

  if (partName.trim() === '') errors.push('パーツ名を入力してください。');

  const maxSend = getMaxSendLimit(cubeType);
  let sendCount = 0;
  let sendOnCount = 0;
  let sendOffCount = 0;
  // Map は挿入順を保つため、エラーの並びは Dart の LinkedHashMap と同じになる
  const typeCounts = new Map<string, number>();

  for (const c of connects) {
    typeCounts.set(c.type, (typeCounts.get(c.type) ?? 0) + 1);
    if (isSendType(c.type)) {
      sendCount++;
      if (c.type === ConnectType.sendOn) sendOnCount++;
      if (c.type === ConnectType.sendOff) sendOffCount++;
    }
    const ch = channelOf(c);
    if (ch < 1 || ch > 999) errors.push('チャンネル番号は 001〜999 の範囲で指定してください。');
  }

  if (sendCount > maxSend) {
    if (cubeType === CubeType.random) {
      errors.push(`ランダムキューブの送信設定は最大 5 個までです。（現在: ${sendCount} 個）`);
    } else if (cubeType === CubeType.buttonOrSwitch) {
      errors.push(`ボタン・スイッチの送信設定は最大 2 個までです。（現在: ${sendCount} 個）`);
    } else {
      errors.push(`「${cubeType}」の送信設定は最大 ${maxSend} 個までです。（現在: ${sendCount} 個）`);
    }
  }

  if (cubeType === CubeType.buttonOrSwitch) {
    if (sendOnCount > 1) errors.push('「送信: オンになる時」は最大 1 個まで設定可能です。');
    if (sendOffCount > 1) errors.push('「送信: オフになる時」は最大 1 個まで設定可能です。');
  }

  if (cubeType === CubeType.logicAnd) {
    if ((typeCounts.get(ConnectType.receiveCond1) ?? 0) > 1) {
      errors.push('混合キューブの「動作: 受信 (条件1)」は最大 1 個まで設定可能です。');
    }
    if ((typeCounts.get(ConnectType.receiveCond2) ?? 0) > 1) {
      errors.push('混合キューブの「動作: 受信 (条件2)」は最大 1 個まで設定可能です。');
    }
  }

  for (const [type, count] of typeCounts) {
    if (!isSendType(type) && count > 1) {
      errors.push(`「${getLabel(type)}」は 1 パーツにつき最大 1 個までしか設定できません。（現在: ${count} 個）`);
    }
  }

  return errors;
}
