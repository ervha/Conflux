// キューブ固有パラメータの選択肢と入力範囲。
// 元データ: lib/ui/screens/parts/widgets/cube_param_editor.dart（範囲と選択肢は現行では画面にだけあった）、
// lib/models/part_item.dart（既定値）。
// 選択肢も現行は表示名そのものが値だったので、内部 ID と表示名に分ける。

/** 選択肢の表。キーが内部 ID、値が表示名。並びは現行の選択肢の順。 */
type OptionTable<K extends string> = Readonly<Record<K, string>>;

function optionIds<K extends string>(table: OptionTable<K>): [K, ...K[]] {
  return Object.keys(table) as [K, ...K[]];
}

export const TEXT_EFFECTS = {
  goal: 'GOAL',
  clear: 'CLEAR',
  game_over: 'GAME OVER',
  success: 'SUCCESS',
  failure: 'FAILURE',
  start: 'START',
  time_up: 'TIME UP',
} as const satisfies OptionTable<string>;
export type TextEffectId = keyof typeof TEXT_EFFECTS;
export const TEXT_EFFECT_IDS = optionIds(TEXT_EFFECTS);

/** サウンドキューブA の SE。 */
export const SOUND_EFFECTS_A = {
  correct: '正解',
  wrong: 'ハズレ',
  quest_clear: 'クエストクリア',
} as const satisfies OptionTable<string>;
export type SoundEffectAId = keyof typeof SOUND_EFFECTS_A;
export const SOUND_EFFECT_A_IDS = optionIds(SOUND_EFFECTS_A);

/** サウンドキューブB の SE。 */
export const SOUND_EFFECTS_B = {
  cheer: '歓声',
  applause: '拍手',
  boo: 'ブーイング',
} as const satisfies OptionTable<string>;
export type SoundEffectBId = keyof typeof SOUND_EFFECTS_B;
export const SOUND_EFFECT_B_IDS = optionIds(SOUND_EFFECTS_B);

/** フローティングマインの移動方向。 */
export const MINE_DIRECTIONS = {
  none: '移動しない',
  left_to_right: '左から右',
  right_to_left: '右から左',
  bottom_to_top: '下から上',
  top_to_bottom: '上から下',
} as const satisfies OptionTable<string>;
export type MineDirectionId = keyof typeof MINE_DIRECTIONS;
export const MINE_DIRECTION_IDS = optionIds(MINE_DIRECTIONS);

/** アクション判定エリアの、送信条件になるアクション。 */
export const ACTION_TYPES = {
  none: '設定しない',
  jump: 'ジャンプ',
  attack: '攻撃',
  step: 'ステップ',
} as const satisfies OptionTable<string>;
export type ActionTypeId = keyof typeof ACTION_TYPES;
export const ACTION_TYPE_IDS = optionIds(ACTION_TYPES);

export interface NumberParamDef {
  readonly label: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly defaultValue: number;
  /**
   * シミュレーションの結果に影響するか。false の項目は保存と編集だけを残し、
   * 画面で「シミュレーションに影響しない」と示す（評価ドキュメント P01、エンジンで使うかは要判断 J9）。
   */
  readonly affectsSimulation: boolean;
}

/** 数値パラメータの入力範囲と既定値。整数だけを受け付ける。 */
export const NUMBER_PARAMS = {
  delaySeconds: { label: '遅延時間', unit: '秒', min: 1, max: 300, defaultValue: 1, affectsSimulation: true },
  targetCount: { label: '目標カウント数', unit: '回', min: 1, max: 30, defaultValue: 2, affectsSimulation: true },
  timerSendSeconds: { label: 'コネクトを送信する秒数', unit: '秒', min: 1, max: 600, defaultValue: 60, affectsSimulation: true },
  timerInitialSeconds: { label: 'タイマーの初期秒数', unit: '秒', min: 1, max: 600, defaultValue: 10, affectsSimulation: true },
  timerAddSeconds: { label: '秒数増加', unit: '秒', min: 1, max: 600, defaultValue: 5, affectsSimulation: true },
  timerSubSeconds: { label: '秒数減少', unit: '秒', min: 1, max: 600, defaultValue: 5, affectsSimulation: true },
  teleportNum: { label: '連動テレポーター番号', unit: '番', min: 1, max: 10, defaultValue: 1, affectsSimulation: false },
  mineReturnTime: { label: '復帰時間', unit: '秒', min: 0, max: 10, defaultValue: 3, affectsSimulation: false },
  mineDistance: { label: '移動距離', unit: '', min: 1, max: 30, defaultValue: 5, affectsSimulation: false },
} as const satisfies Record<string, NumberParamDef>;

export type NumberParamKey = keyof typeof NUMBER_PARAMS;

export interface ChoiceParamDef {
  readonly label: string;
  /** シミュレーションの結果に影響するか（NumberParamDef と同じ意味）。 */
  readonly affectsSimulation: boolean;
}

/** 選択式パラメータの表示名。選択肢と既定値はキューブ種別ごとに決まる（schema.ts の defaultCubeParams）。 */
export const CHOICE_PARAMS = {
  textEffect: { label: 'テキスト演出種類', affectsSimulation: true },
  soundEffect: { label: 'サウンド演出 (SE)', affectsSimulation: true },
  mineDirection: { label: '移動方向', affectsSimulation: false },
  actionType: { label: '送信条件になるアクション', affectsSimulation: false },
} as const satisfies Record<string, ChoiceParamDef>;

export const OPTIONAL_CUBE_PARAM_KEYS = Object.keys({ ...NUMBER_PARAMS, ...CHOICE_PARAMS });

/** チャンネル番号の範囲。保存は数値で、表示するときに3桁へ整形する。 */
export const CHANNEL_RANGE = { min: 1, max: 999 } as const;
