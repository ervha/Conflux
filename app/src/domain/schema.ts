// パーツ・コネクト行・スペースの Zod スキーマ（評価ドキュメント P01・P02）。
// 入力範囲と検証規則（現行の lib/core/utils/validation_utils.dart の validatePart）をここに集める。
// 編集画面、取り込み、同期で受信したパーツが同じスキーマを使う前提。

import { z } from 'zod';
import {
  CONNECT_TYPE_IDS,
  ConnectType,
  type ConnectTypeId,
  getConnectLabel,
  isSendType,
} from './connectTypes';
import {
  ACTION_TYPE_IDS,
  CHANNEL_RANGE,
  MINE_DIRECTION_IDS,
  NUMBER_PARAMS,
  type NumberParamKey,
  SOUND_EFFECT_A_IDS,
  SOUND_EFFECT_B_IDS,
  TEXT_EFFECT_IDS,
} from './cubeParams';
import { CUBE_TYPE_IDS, CUBE_TYPES, CubeType, type CubeTypeId, getCubeLabel, isSwitchCube } from './cubeTypes';

// ---------------------------------------------------------------------------
// 共通の部品

/** パーツ・行・スペースの ID。形式（UUID など）はまだ決めていない。 */
export const idSchema = z.string().min(1, 'ID が空です。');

/**
 * 並び順のキー（文字列の分数インデックス）。同じ値のときは ID で順序を決める。
 * 使うライブラリと文字の範囲はまだ決めていないため、空でないことだけを確かめる。
 */
export const orderKeySchema = z.string().min(1, '並び順のキーが空です。');

export const cubeTypeSchema = z.enum(CUBE_TYPE_IDS, { error: 'キューブ種別が不明です。' });
export const connectTypeSchema = z.enum(CONNECT_TYPE_IDS, { error: 'コネクト種別が不明です。' });

export const channelSchema = z
  .number({ error: 'チャンネル番号は数値で指定してください。' })
  .int('チャンネル番号は整数で指定してください。')
  .min(CHANNEL_RANGE.min, 'チャンネル番号は 001〜999 の範囲で指定してください。')
  .max(CHANNEL_RANGE.max, 'チャンネル番号は 001〜999 の範囲で指定してください。');

function numberParam(key: NumberParamKey) {
  const { label, min, max } = NUMBER_PARAMS[key];
  const rangeMessage = `「${label}」は ${min}〜${max} の範囲で指定してください。`;
  return z
    .number({ error: `「${label}」は数値で指定してください。` })
    .int(`「${label}」は整数で指定してください。`)
    .min(min, rangeMessage)
    .max(max, rangeMessage);
}

/**
 * タグ。キーがタグの文字列、値は常に true（同時の追加が両方残るようにマップで持つ）。
 * 前後の空白は許さない。使える文字（カンマや空白、Firestore のフィールド名の制約）はまだ決めていない。
 */
export const tagsSchema = z.record(
  z.string().refine((tag) => tag !== '' && tag === tag.trim(), 'タグが空か、前後に空白があります。'),
  z.literal(true),
);

// ---------------------------------------------------------------------------
// コネクト行

export const connectRowSchema = z.object({
  type: connectTypeSchema,
  channel: channelSchema,
  /** 利用者のメモ（現行の label）。 */
  label: z.string(),
  order: orderKeySchema,
});

export type ConnectRow = z.infer<typeof connectRowSchema>;

/** コネクト行は「行 ID をキーにしたマップ＋順序の値」で持つ。 */
export const connectRowsSchema = z.record(idSchema, connectRowSchema);

export type ConnectRows = z.infer<typeof connectRowsSchema>;

function omitLegacyConnects(rows: ConnectRows, ignored: readonly ConnectTypeId[]): ConnectRows {
  return Object.fromEntries(Object.entries(rows).filter(([, row]) => !ignored.includes(row.type)));
}

export interface OrderedConnectRow extends ConnectRow {
  readonly id: string;
}

/** 行を順序の値で並べる。同じ値のときは ID の文字コード順（どのクライアントでも同じ並びになる）。 */
export function sortConnectRows(rows: ConnectRows): OrderedConnectRow[] {
  return Object.entries(rows)
    .map(([id, row]) => ({ id, ...row }))
    .sort((a, b) => compareKeys(a.order, b.order) || compareKeys(a.id, b.id));
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// パーツ

const partBaseSchema = z.object({
  id: idSchema,
  spaceId: idSchema,
  name: z.string(),
  description: z.string(),
  tags: tagsSchema,
  order: orderKeySchema,
  isVisible: z.boolean(),
  isTouchable: z.boolean(),
  isAccessible: z.boolean(),
  isConnectEnabled: z.boolean(),
  x: z.number().finite(),
  y: z.number().finite(),
  connects: connectRowsSchema,
});

/**
 * キューブ種別ごとの固有パラメータ。判別共用体にして、関係のない値を持たない。
 * z.object は知らない項目を取り除くので、種別を変えたあとに解析すると、使えない値は捨てられる。
 */
const cubeVariants = [
  partBaseSchema.extend({ cubeType: z.literal(CubeType.footSwitch) }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.footSwitchB) }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.accessSwitch) }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.commonOther) }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.logicAnd) }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.counter), targetCount: numberParam('targetCount') }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.delay), delaySeconds: numberParam('delaySeconds') }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.random) }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.timerA),
    timerSendSeconds: numberParam('timerSendSeconds'),
    timerAddSeconds: numberParam('timerAddSeconds'),
    timerSubSeconds: numberParam('timerSubSeconds'),
  }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.timerB),
    timerInitialSeconds: numberParam('timerInitialSeconds'),
    timerAddSeconds: numberParam('timerAddSeconds'),
    timerSubSeconds: numberParam('timerSubSeconds'),
  }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.textEffect),
    textEffect: z.enum(TEXT_EFFECT_IDS, { error: 'テキスト演出の種類が不明です。' }),
  }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.soundA),
    soundEffect: z.enum(SOUND_EFFECT_A_IDS, { error: 'サウンド演出の種類が不明です。' }),
  }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.soundB),
    soundEffect: z.enum(SOUND_EFFECT_B_IDS, { error: 'サウンド演出の種類が不明です。' }),
  }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.arksDecoy),
    connects: connectRowsSchema.overwrite((rows) => omitLegacyConnects(rows, [ConnectType.showMessage])),
  }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.messagePack),
    isTouchable: z.boolean().overwrite(() => false),
    connects: connectRowsSchema.overwrite((rows) =>
      omitLegacyConnects(rows, [ConnectType.enableTouchable, ConnectType.disableTouchable])),
  }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.teleporter), teleportNum: numberParam('teleportNum') }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.transferGate), teleportNum: numberParam('teleportNum') }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.floatingMine),
    mineDirection: z.enum(MINE_DIRECTION_IDS, { error: '移動方向が不明です。' }),
    mineReturnTime: numberParam('mineReturnTime'),
    mineDistance: numberParam('mineDistance'),
  }),
  partBaseSchema.extend({ cubeType: z.literal(CubeType.touchArea) }),
  partBaseSchema.extend({
    cubeType: z.literal(CubeType.actionArea),
    actionType: z.enum(ACTION_TYPE_IDS, { error: '送信条件のアクションが不明です。' }),
  }),
] as const;

/** 形と入力範囲だけを確かめるスキーマ（コネクト行の数の規則は含まない）。 */
export const partShapeSchema = z.discriminatedUnion('cubeType', cubeVariants, {
  error: 'キューブ種別が不明です。',
});

function normalizeSavedPart(input: unknown): unknown {
  if (typeof input === 'object' && input !== null && !Array.isArray(input)
    && !Object.hasOwn(input, 'isConnectEnabled')
    && 'initialDisabled' in input && typeof input.initialDisabled === 'boolean') {
    return { ...input, isConnectEnabled: !input.initialDisabled };
  }
  return input;
}

/** 保存データの旧項目を読み取り、新しいパーツの形にそろえる。 */
export const savedPartShapeSchema = z.preprocess(normalizeSavedPart, partShapeSchema);

/** 検証規則の識別子。画面や受信時の「要修正」の印で、規則ごとに扱いを変えるときに使う。 */
export type PartRule =
  | 'name_required'
  | 'send_limit'
  | 'send_on_duplicate'
  | 'send_off_duplicate'
  | 'logic_cond1_duplicate'
  | 'logic_cond2_duplicate'
  | 'receive_duplicate';

/**
 * パーツのスキーマ（形・入力範囲・検証規則）。
 * 規則は現行の validatePart と同じで、エラーの並びも同じ（行は順序の値で並べて数える）。
 * 型が違うなど形が壊れているときは、規則の確認は行わない。
 */
export const partSchema = partShapeSchema.superRefine((part, ctx) => {
  const issue = (rule: PartRule, message: string, path: PropertyKey[]) => {
    ctx.addIssue({ code: 'custom', message, path, params: { rule } });
  };

  if (part.name.trim() === '') issue('name_required', 'パーツ名を入力してください。', ['name']);

  const cube: CubeTypeId = part.cubeType;
  const rows = sortConnectRows(part.connects);
  let sendCount = 0;
  let sendOnCount = 0;
  let sendOffCount = 0;
  // Map は挿入順を保つため、重複のエラーは現行（Dart の LinkedHashMap）と同じ並びになる
  const typeCounts = new Map<ConnectTypeId, number>();

  for (const row of rows) {
    typeCounts.set(row.type, (typeCounts.get(row.type) ?? 0) + 1);
    if (isSendType(row.type)) {
      sendCount++;
      if (row.type === ConnectType.sendOn) sendOnCount++;
      if (row.type === ConnectType.sendOff) sendOffCount++;
    }
  }

  const maxSend = CUBE_TYPES[cube].maxSend;
  if (sendCount > maxSend) {
    const current = `（現在: ${sendCount} 個）`;
    if (cube === CubeType.random) {
      issue('send_limit', `ランダムキューブの送信設定は最大 5 個までです。${current}`, ['connects']);
    } else if (isSwitchCube(cube)) {
      issue('send_limit', `ボタン・スイッチの送信設定は最大 2 個までです。${current}`, ['connects']);
    } else {
      issue('send_limit', `「${getCubeLabel(cube)}」の送信設定は最大 ${maxSend} 個までです。${current}`, ['connects']);
    }
  }

  if (isSwitchCube(cube)) {
    if (sendOnCount > 1) {
      issue('send_on_duplicate', '「送信: オンになる時」は最大 1 個まで設定可能です。', ['connects']);
    }
    if (sendOffCount > 1) {
      issue('send_off_duplicate', '「送信: オフになる時」は最大 1 個まで設定可能です。', ['connects']);
    }
  }

  if (cube === CubeType.logicAnd) {
    if ((typeCounts.get(ConnectType.receiveCond1) ?? 0) > 1) {
      issue('logic_cond1_duplicate', '混合キューブの「動作: 受信 (条件1)」は最大 1 個まで設定可能です。', ['connects']);
    }
    if ((typeCounts.get(ConnectType.receiveCond2) ?? 0) > 1) {
      issue('logic_cond2_duplicate', '混合キューブの「動作: 受信 (条件2)」は最大 1 個まで設定可能です。', ['connects']);
    }
  }

  for (const [type, count] of typeCounts) {
    if (!isSendType(type) && count > 1) {
      issue(
        'receive_duplicate',
        `「${getConnectLabel(type)}」は 1 パーツにつき最大 1 個までしか設定できません。（現在: ${count} 個）`,
        ['connects'],
      );
    }
  }
});

export type Part = z.infer<typeof partSchema>;
export type PartOf<C extends CubeTypeId> = Extract<Part, { cubeType: C }>;

export interface PartIssue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
  /** 検証規則の違反なら規則の識別子。形や入力範囲の違反なら undefined。 */
  readonly rule: PartRule | undefined;
}

export type PartCheckResult = { ok: true; part: Part } | { ok: false; issues: PartIssue[] };

/** パーツを確かめる。編集画面の保存、取り込み、受信で共通に使う。 */
export function checkPart(input: unknown): PartCheckResult {
  const result = partSchema.safeParse(normalizeSavedPart(input));
  if (result.success) return { ok: true, part: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((i) => ({
      path: i.path,
      message: i.message,
      rule: i.code === 'custom' ? (i.params?.rule as PartRule | undefined) : undefined,
    })),
  };
}

/** エラーメッセージだけを返す（現行の validatePart の戻り値に当たる）。 */
export function validatePart(input: unknown): string[] {
  const result = checkPart(input);
  return result.ok ? [] : result.issues.map((i) => i.message);
}

// ---------------------------------------------------------------------------
// 既定値

type CubeParams<C extends CubeTypeId> = Omit<PartOf<C>, keyof z.infer<typeof partBaseSchema> | 'cubeType'>;

/** キューブ種別ごとの固有パラメータの既定値（現行の PartItem の既定値と、種別を選んだときの SE の初期値）。 */
export function defaultCubeParams<C extends CubeTypeId>(cube: C): CubeParams<C> {
  const n = (key: NumberParamKey) => NUMBER_PARAMS[key].defaultValue;
  const table: { [K in CubeTypeId]: CubeParams<K> } = {
    [CubeType.footSwitch]: {},
    [CubeType.footSwitchB]: {},
    [CubeType.accessSwitch]: {},
    [CubeType.commonOther]: {},
    [CubeType.logicAnd]: {},
    [CubeType.counter]: { targetCount: n('targetCount') },
    [CubeType.delay]: { delaySeconds: n('delaySeconds') },
    [CubeType.random]: {},
    [CubeType.timerA]: {
      timerSendSeconds: n('timerSendSeconds'),
      timerAddSeconds: n('timerAddSeconds'),
      timerSubSeconds: n('timerSubSeconds'),
    },
    [CubeType.timerB]: {
      timerInitialSeconds: n('timerInitialSeconds'),
      timerAddSeconds: n('timerAddSeconds'),
      timerSubSeconds: n('timerSubSeconds'),
    },
    [CubeType.textEffect]: { textEffect: 'goal' },
    [CubeType.soundA]: { soundEffect: 'correct' },
    [CubeType.soundB]: { soundEffect: 'cheer' },
    [CubeType.arksDecoy]: {},
    [CubeType.messagePack]: {},
    [CubeType.teleporter]: { teleportNum: n('teleportNum') },
    [CubeType.transferGate]: { teleportNum: n('teleportNum') },
    [CubeType.floatingMine]: {
      mineDirection: 'none',
      mineReturnTime: n('mineReturnTime'),
      mineDistance: n('mineDistance'),
    },
    [CubeType.touchArea]: {},
    [CubeType.actionArea]: { actionType: 'none' },
  };
  return table[cube];
}

export interface NewPartInit<C extends CubeTypeId> {
  id: string;
  spaceId: string;
  cubeType: C;
  order: string;
  name?: string;
  x?: number;
  y?: number;
}

/**
 * 新しいパーツを既定値で作る。表示とコネクト送受信の初期値は判定エリアかどうかで変わる（現行どおり）。
 * 名前を省くと空のまま作るため、partSchema では name_required の違反になる。
 */
export function createPart<C extends CubeTypeId>(init: NewPartInit<C>): PartOf<C> {
  const area = CUBE_TYPES[init.cubeType].area;
  return {
    id: init.id,
    spaceId: init.spaceId,
    name: init.name ?? '',
    description: '',
    tags: {},
    order: init.order,
    isVisible: !area,
    isTouchable: init.cubeType !== CubeType.messagePack,
    isAccessible: true,
    isConnectEnabled: !area,
    x: init.x ?? 100,
    y: init.y ?? 100,
    connects: {},
    cubeType: init.cubeType,
    ...defaultCubeParams(init.cubeType),
  } as PartOf<C>;
}

// ---------------------------------------------------------------------------
// スペース

/** スペースは ID で識別し、名前は項目の1つにする（同名を許す）。 */
export const spaceSchema = z.object({
  id: idSchema,
  name: z.string().refine((name) => name.trim() !== '', 'スペース名を入力してください。'),
});

export type Space = z.infer<typeof spaceSchema>;
