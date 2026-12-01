// キューブ種別とその分類の定義。
// lib/core/constants/cube_constants.dart の CubeCategory・CubeType を基に、試作Aを経て移植。
// 現行は日本語の表示名そのものが値だった。ここでは英数字の内部 ID を値にし、表示名は項目の1つにする。

import { ConnectType, type ConnectTypeId } from './connectTypes';

export const CubeCategory = {
  basic: 'basic',
  logic: 'logic',
  timerSound: 'timer_sound',
  gimmick: 'gimmick',
  area: 'area',
} as const;

export type CubeCategoryId = (typeof CubeCategory)[keyof typeof CubeCategory];

/** 分類の表示名。並びは選択肢での表示順（現行の CubeCategory.all）。 */
export const CUBE_CATEGORIES = {
  [CubeCategory.basic]: { label: '基本・一般パーツ' },
  [CubeCategory.logic]: { label: '論理・制御キューブ' },
  [CubeCategory.timerSound]: { label: 'タイマー・演出キューブ' },
  [CubeCategory.gimmick]: { label: 'ギミック・特殊パーツ' },
  [CubeCategory.area]: { label: '判定エリア' },
} as const satisfies Record<CubeCategoryId, { label: string }>;

export const CUBE_CATEGORY_IDS = Object.values(CubeCategory) as [CubeCategoryId, ...CubeCategoryId[]];

/** キューブ種別の内部 ID。保存・同期・判定にはこの値だけを使う。 */
export const CubeType = {
  footSwitch: 'foot_switch',
  footSwitchB: 'foot_switch_b',
  accessSwitch: 'access_switch',
  commonOther: 'common_other',
  logicAnd: 'logic_and',
  counter: 'counter',
  delay: 'delay',
  random: 'random',
  timerA: 'timer_a',
  timerB: 'timer_b',
  textEffect: 'text_effect',
  soundA: 'sound_a',
  soundB: 'sound_b',
  arksDecoy: 'arks_decoy',
  messagePack: 'message_pack',
  // 保存済みの teleporter はスペース内テレポーターとして扱う。
  teleporter: 'teleporter',
  transferGate: 'transfer_gate',
  floatingMine: 'floating_mine',
  touchArea: 'touch_area',
  actionArea: 'action_area',
} as const;

export type CubeTypeId = (typeof CubeType)[keyof typeof CubeType];

export interface CubeTypeDef {
  /** 表示名（現行で値として使っていた文字列）。 */
  readonly label: string;
  readonly category: CubeCategoryId;
  /** 送信行の上限（現行の getMaxSendLimit）。検証で使う。 */
  readonly maxSend: number;
  /**
   * 受信行の上限（現行の getMaxReceiveLimit）。現行では定義だけで呼ばれていない。
   * 適用するかは要判断 J9 の結論に従う（評価ドキュメント P02）。検証ではまだ使わない。
   */
  readonly maxReceive: number;
  /** 初期状態の「接触」を設定できるか（現行の isTouchableSupported）。 */
  readonly touchableSupported: boolean;
  /** 初期状態の「アクセス」を設定できるか（現行の isAccessibleSupported）。 */
  readonly accessibleSupported: boolean;
  /** 直接操作に使う経路。未割り当ての種別では省略する。 */
  readonly userTriggerKind?: 'touch' | 'access' | 'action';
  /** 判定エリアか（現行の isArea）。新規作成時の表示とコネクト送受信の初期値に使う。 */
  readonly area: boolean;
}

/** キューブ種別の定義表。並びは現行の CubeType.all（分類ごとの表示順と同じ）。 */
export const CUBE_TYPES = {
  [CubeType.footSwitch]: def('フットスイッチ', CubeCategory.basic, { userTriggerKind: 'touch', maxSend: 2, accessibleSupported: true }),
  [CubeType.footSwitchB]: def('フットスイッチB', CubeCategory.basic, { userTriggerKind: 'touch', maxSend: 2, accessibleSupported: true }),
  [CubeType.accessSwitch]: def('アクセススイッチ', CubeCategory.basic, { userTriggerKind: 'access', maxSend: 2, accessibleSupported: true }),
  [CubeType.commonOther]: def('共通/その他', CubeCategory.basic, { maxSend: 0, accessibleSupported: true }),
  [CubeType.logicAnd]: def('混合キューブ', CubeCategory.logic, { userTriggerKind: 'touch', maxReceive: 2 }),
  [CubeType.counter]: def('カウントアップキューブ', CubeCategory.logic, { userTriggerKind: 'touch', maxReceive: 2 }),
  [CubeType.delay]: def('ディレイキューブ', CubeCategory.logic, { userTriggerKind: 'touch', maxReceive: 7 }),
  [CubeType.random]: def('ランダムキューブ', CubeCategory.logic, { userTriggerKind: 'touch', maxSend: 5, maxReceive: 7 }),
  [CubeType.timerA]: def('タイマーキューブ', CubeCategory.timerSound, { userTriggerKind: 'touch', maxReceive: 3 }),
  [CubeType.timerB]: def('タイマーキューブB (減少)', CubeCategory.timerSound, { userTriggerKind: 'touch', maxReceive: 3 }),
  [CubeType.textEffect]: def('テキスト演出キューブ', CubeCategory.timerSound, { userTriggerKind: 'touch' }),
  [CubeType.soundA]: def('サウンドキューブ', CubeCategory.timerSound, { userTriggerKind: 'touch' }),
  [CubeType.soundB]: def('サウンドキューブB (歓声・拍手・ブーイング)', CubeCategory.timerSound, { userTriggerKind: 'touch' }),
  [CubeType.arksDecoy]: def('アークスデコイ', CubeCategory.gimmick, { userTriggerKind: 'access', accessibleSupported: true }),
  [CubeType.messagePack]: def('メッセージパック', CubeCategory.gimmick, { userTriggerKind: 'access', accessibleSupported: true, touchableSupported: false }),
  [CubeType.teleporter]: def('スペース内テレポーター', CubeCategory.gimmick, {
    userTriggerKind: 'access',
    touchableSupported: false,
    accessibleSupported: true,
  }),
  [CubeType.transferGate]: def('転移門', CubeCategory.gimmick, {
    userTriggerKind: 'access',
    touchableSupported: false,
    accessibleSupported: true,
  }),
  [CubeType.floatingMine]: def('フローティングマイン', CubeCategory.gimmick, { userTriggerKind: 'touch' }),
  [CubeType.touchArea]: def('接触判定エリア', CubeCategory.area, { userTriggerKind: 'touch', area: true }),
  [CubeType.actionArea]: def('アクション判定エリア', CubeCategory.area, { userTriggerKind: 'action', area: true, touchableSupported: false }),
} as const satisfies Record<CubeTypeId, CubeTypeDef>;

function def(label: string, category: CubeCategoryId, overrides: Partial<CubeTypeDef> = {}): CubeTypeDef {
  return {
    label,
    category,
    maxSend: 1,
    maxReceive: 8,
    touchableSupported: true,
    accessibleSupported: false,
    area: false,
    ...overrides,
  };
}

/** すべてのキューブ種別の ID（定義表の並び）。Zod の enum に使う。 */
export const CUBE_TYPE_IDS = Object.values(CubeType) as [CubeTypeId, ...CubeTypeId[]];

const CUBE_TYPE_ID_SET: ReadonlySet<string> = new Set(CUBE_TYPE_IDS);

export function isCubeTypeId(value: string): value is CubeTypeId {
  return CUBE_TYPE_ID_SET.has(value);
}

export function getCubeLabel(cube: CubeTypeId): string {
  return CUBE_TYPES[cube].label;
}

/** 分類ごとのキューブ種別（現行の categorizedCubes）。選択肢の表示に使う。 */
export function getCubesByCategory(): { category: CubeCategoryId; cubes: CubeTypeId[] }[] {
  return CUBE_CATEGORY_IDS.map((category) => ({
    category,
    cubes: CUBE_TYPE_IDS.filter((cube) => CUBE_TYPES[cube].category === category),
  }));
}

/** タイマー系か。現行の `startsWith('タイマー')` の代わり。 */
export function isTimerCube(cube: CubeTypeId): boolean {
  return cube === CubeType.timerA || cube === CubeType.timerB;
}

/** サウンド系か。現行の `startsWith(CubeType.soundA)` などの代わり。 */
export function isSoundCube(cube: CubeTypeId): boolean {
  return cube === CubeType.soundA || cube === CubeType.soundB;
}

export function isSwitchCube(cube: CubeTypeId): boolean {
  return cube === CubeType.footSwitch || cube === CubeType.footSwitchB || cube === CubeType.accessSwitch;
}

export function isMessageCube(cube: CubeTypeId): boolean {
  return cube === CubeType.arksDecoy || cube === CubeType.messagePack;
}

/** 選べる送信種別（現行の getSendOptions）。先頭が新しい行の既定値。 */
export function getSendOptions(cube: CubeTypeId): ConnectTypeId[] {
  switch (cube) {
    case CubeType.footSwitch:
    case CubeType.footSwitchB:
    case CubeType.accessSwitch:
      return [ConnectType.sendOn, ConnectType.sendOff];
    case CubeType.timerA:
    case CubeType.timerB:
      return [ConnectType.sendTimerExpire];
    case CubeType.textEffect:
    case CubeType.soundA:
    case CubeType.soundB:
      return [ConnectType.sendEffectEnd];
    case CubeType.logicAnd:
      return [ConnectType.sendLogicSatisfied];
    case CubeType.counter:
      return [ConnectType.sendCountReached];
    case CubeType.delay:
      return [ConnectType.sendDelayElapsed];
    case CubeType.random:
      return [ConnectType.sendRandom];
    case CubeType.arksDecoy:
    case CubeType.messagePack:
    case CubeType.transferGate:
    case CubeType.teleporter:
    case CubeType.floatingMine:
    case CubeType.touchArea:
    case CubeType.actionArea:
      return [ConnectType.sendActionInteract];
    case CubeType.commonOther:
      return [];
  }
}

/** 選べる受信種別（現行の getReceiveOptions）。先頭が新しい行の既定値。 */
export function getReceiveOptions(cube: CubeTypeId): ConnectTypeId[] {
  const list: ConnectTypeId[] = [];
  if (cube === CubeType.logicAnd) list.push(ConnectType.receiveCond1, ConnectType.receiveCond2);
  else if (cube === CubeType.delay) list.push(ConnectType.receiveDelay);
  else if (cube === CubeType.random) list.push(ConnectType.receiveRandom);
  else if (cube === CubeType.counter) list.push(ConnectType.incrementCount);
  else if (isTimerCube(cube)) list.push(ConnectType.timerStart);
  else if (isSwitchCube(cube)) list.push(ConnectType.turnOn);
  else if (cube === CubeType.textEffect) list.push(ConnectType.playTextEffect);
  else if (isSoundCube(cube)) list.push(ConnectType.playSoundEffect);
  else if (cube === CubeType.messagePack) list.push(ConnectType.showMessage);

  list.push(ConnectType.enable, ConnectType.disable, ConnectType.show, ConnectType.hide);

  if (CUBE_TYPES[cube].touchableSupported) {
    list.push(ConnectType.enableTouchable, ConnectType.disableTouchable);
  }
  if (CUBE_TYPES[cube].accessibleSupported) {
    list.push(ConnectType.enableAccessible, ConnectType.disableAccessible);
  }
  if (isSwitchCube(cube)) {
    list.push(ConnectType.turnOff);
  }

  if (isTimerCube(cube)) {
    list.push(
      ConnectType.timerStop,
      ConnectType.timerAdd,
      ConnectType.timerSub,
      ConnectType.timerReset,
    );
  } else if (cube === CubeType.logicAnd) {
    list.push(ConnectType.resetReceived);
  } else if (cube === CubeType.counter) {
    list.push(ConnectType.resetCount);
  }

  return list;
}
