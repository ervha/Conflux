// Dart の比較用フィクスチャで使われる表示名を、現在の内部 ID に対応させる。
import { CUBE_TYPE_IDS, CUBE_TYPES, CubeType, type CubeTypeId } from '@/domain';

const cubeIdByLabel = new Map<string, CubeTypeId>(CUBE_TYPE_IDS.map((id) => [CUBE_TYPES[id].label, id]));

cubeIdByLabel.set('スペース内テレポーター・転移門', CubeType.teleporter);
cubeIdByLabel.set('ボタンやスイッチ', CubeType.footSwitch);
cubeIdByLabel.set('アークスデコイ・メッセージパック', CubeType.arksDecoy);
cubeIdByLabel.set('タイマーキューブA (増加)', CubeType.timerA);
cubeIdByLabel.set('サウンドキューブA (正解・ハズレ・クリア)', CubeType.soundA);

export function legacyCubeType(label: string): CubeTypeId {
  const id = cubeIdByLabel.get(label);
  if (!id) throw new Error(`unknown cube type: ${label}`);
  return id;
}
