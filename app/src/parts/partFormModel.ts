// パーツ管理 UI（P07）のフォーム状態・検証ブリッジ・入力補助の純粋関数。
// 数値範囲と検証規則は UI 側へ複製せず、すべて @/domain の partSchema / checkPart に委ねる。
import type { FieldError, FieldErrors, Resolver } from 'react-hook-form';
import { nextAvailableChannel } from '@/analysis';
import {
  REMOVE,
  diffParts,
  isOrderKey,
  keyBetween,
  keysBetween,
  randomId,
  type FieldEdit,
} from '@/data';
import {
  CHANNEL_RANGE,
  CONNECT_TYPES,
  CUBE_TYPES,
  CubeType,
  NUMBER_PARAMS,
  OPTIONAL_CUBE_PARAM_KEYS,
  checkPart,
  createPart,
  defaultCubeParams,
  getConnectLabel,
  getReceiveOptions,
  getSendOptions,
  isSendType,
  isTimerCube,
  sortConnectRows,
  type ActionTypeId,
  type ConnectRow,
  type ConnectTypeId,
  type CubeTypeId,
  type MineDirectionId,
  type Part,
  type PartIssue,
  type SoundEffectAId,
  type SoundEffectBId,
  type TextEffectId,
} from '@/domain';
import { GRID_SIZE, nodeHeight, type Point } from '@/layout';
import { NODE } from '@/theme/dimensions';

export interface ConnectRowFormValue {
  rowId: string;
  type: ConnectTypeId;
  channel: string;
  label: string;
  order: string;
}

export interface PartFormValues {
  name: string;
  cubeType: CubeTypeId;
  description: string;
  tags: string[];
  isVisible: boolean;
  isTouchable: boolean;
  isAccessible: boolean;
  isConnectEnabled: boolean;
  connects: ConnectRowFormValue[];
  delaySeconds: string;
  targetCount: string;
  timerInitialSeconds: string;
  timerAddSeconds: string;
  timerSubSeconds: string;
  timerSendSeconds: string;
  textEffect: TextEffectId;
  soundEffect: SoundEffectAId | SoundEffectBId;
  teleportNum: string;
  mineDirection: MineDirectionId;
  mineReturnTime: string;
  mineDistance: string;
  actionType: ActionTypeId;
}

export interface PartDraftMeta {
  readonly id: string;
  readonly spaceId: string;
  readonly order: string;
  readonly x: number;
  readonly y: number;
}

export type PartEditorTarget =
  | { readonly mode: 'create'; readonly cubeType: CubeTypeId }
  | { readonly mode: 'edit'; readonly partId: string };

const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const CUBE_PARAM_FIELD_KEYS = new Set<string>(OPTIONAL_CUBE_PARAM_KEYS);

const PARAM_DEFAULTS = {
  delaySeconds: String(NUMBER_PARAMS.delaySeconds.defaultValue),
  targetCount: String(NUMBER_PARAMS.targetCount.defaultValue),
  timerInitialSeconds: String(NUMBER_PARAMS.timerInitialSeconds.defaultValue),
  timerAddSeconds: String(NUMBER_PARAMS.timerAddSeconds.defaultValue),
  timerSubSeconds: String(NUMBER_PARAMS.timerSubSeconds.defaultValue),
  timerSendSeconds: String(NUMBER_PARAMS.timerSendSeconds.defaultValue),
  textEffect: 'goal' as TextEffectId,
  soundEffect: 'correct' as SoundEffectAId | SoundEffectBId,
  teleportNum: String(NUMBER_PARAMS.teleportNum.defaultValue),
  mineDirection: 'none' as MineDirectionId,
  mineReturnTime: String(NUMBER_PARAMS.mineReturnTime.defaultValue),
  mineDistance: String(NUMBER_PARAMS.mineDistance.defaultValue),
  actionType: 'none' as ActionTypeId,
} as const;

/** menuLabel が null のコネクト種別を除いた送信選択肢を返す。 */
export function getSelectableSendOptions(cube: CubeTypeId): ConnectTypeId[] {
  return getSendOptions(cube).filter((t) => CONNECT_TYPES[t].menuLabel !== null);
}

/** menuLabel が null のコネクト種別を除いた受信選択肢を返す。 */
export function getSelectableReceiveOptions(cube: CubeTypeId): ConnectTypeId[] {
  return getReceiveOptions(cube).filter((t) => CONNECT_TYPES[t].menuLabel !== null);
}

/** 指定キューブで選択肢に表示可能なコネクト種別か。 */
export function isSelectableConnectType(cube: CubeTypeId, type: ConnectTypeId): boolean {
  return (
    getSelectableSendOptions(cube).includes(type) ||
    getSelectableReceiveOptions(cube).includes(type)
  );
}

const NEW_PART_ORIGIN = { x: 100, y: 100 };

export function computeNewPartPosition(
  existingParts: readonly Part[],
  newPart: Pick<Part, 'connects' | 'description'>,
): Point {
  const height = nodeHeight(newPart);
  const occupied = existingParts.map((part) => ({
    left: part.x,
    top: part.y,
    right: part.x + NODE.width,
    bottom: part.y + nodeHeight(part),
  }));

  // 従来の候補順で、空きが見つかるまで格子の列を右へ増やす。
  for (let col = 0; ; col++) {
    for (let row = 0; row < 10; row++) {
      const x = NEW_PART_ORIGIN.x + col * 320 + row * GRID_SIZE;
      const y = NEW_PART_ORIGIN.y + row * GRID_SIZE;
      const overlaps = occupied.some(({ left, top, right, bottom }) =>
        x < right && x + NODE.width > left && y < bottom && y + height > top,
      );
      if (!overlaps) return { x, y };
    }
  }
}

export function buildNewPartMeta(spaceId: string): PartDraftMeta {
  return {
    id: randomId(),
    spaceId,
    order: keyBetween(null, null),
    ...NEW_PART_ORIGIN,
  };
}

function applyCubeDefaultsToFormParams(
  cubeType: CubeTypeId,
): Pick<
  PartFormValues,
  | 'delaySeconds'
  | 'targetCount'
  | 'timerInitialSeconds'
  | 'timerAddSeconds'
  | 'timerSubSeconds'
  | 'timerSendSeconds'
  | 'textEffect'
  | 'soundEffect'
  | 'teleportNum'
  | 'mineDirection'
  | 'mineReturnTime'
  | 'mineDistance'
  | 'actionType'
> {
  const base = { ...PARAM_DEFAULTS };
  const defaults = defaultCubeParams(cubeType);
  switch (cubeType) {
    case CubeType.counter: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.counter>>;
      return { ...base, targetCount: String(p.targetCount) };
    }
    case CubeType.delay: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.delay>>;
      return { ...base, delaySeconds: String(p.delaySeconds) };
    }
    case CubeType.textEffect: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.textEffect>>;
      return { ...base, textEffect: p.textEffect };
    }
    case CubeType.soundA: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.soundA>>;
      return { ...base, soundEffect: p.soundEffect };
    }
    case CubeType.soundB: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.soundB>>;
      return { ...base, soundEffect: p.soundEffect };
    }
    case CubeType.transferGate:
    case CubeType.teleporter: {
      const p = defaultCubeParams(cubeType);
      return { ...base, teleportNum: String(p.teleportNum) };
    }
    case CubeType.floatingMine: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.floatingMine>>;
      return {
        ...base,
        mineDirection: p.mineDirection,
        mineReturnTime: String(p.mineReturnTime),
        mineDistance: String(p.mineDistance),
      };
    }
    case CubeType.actionArea: {
      const p = defaults as ReturnType<typeof defaultCubeParams<typeof CubeType.actionArea>>;
      return { ...base, actionType: p.actionType };
    }
    default:
      return base;
  }
}

/** 新規パーツの既定フォーム値を createPart の初期値から組み立てる。 */
export function buildNewPartFormValues(
  cubeType: CubeTypeId,
  firstRowId = randomId(),
): PartFormValues {
  const initial = createPart({
    id: 'draft',
    spaceId: 'draft',
    cubeType,
    order: keyBetween(null, null),
  });
  const sendOptions = getSelectableSendOptions(cubeType);
  const firstType = sendOptions[0] ?? getSendOptions(cubeType)[0];

  return {
    name: initial.name,
    cubeType,
    description: initial.description,
    tags: [],
    isVisible: initial.isVisible,
    isTouchable: initial.isTouchable,
    isAccessible: initial.isAccessible,
    isConnectEnabled: initial.isConnectEnabled,
    connects: firstType === undefined ? [] : [
      {
        rowId: firstRowId,
        type: firstType,
        channel: String(CHANNEL_RANGE.min),
        label: '',
        order: keyBetween(null, null),
      },
    ],
    ...applyCubeDefaultsToFormParams(cubeType),
  };
}

/** 既存の Part をフォーム値へ変換する。 */
export function partToFormValues(part: Part): PartFormValues {
  const params = { ...PARAM_DEFAULTS };
  switch (part.cubeType) {
    case CubeType.counter:
      params.targetCount = String(part.targetCount);
      break;
    case CubeType.delay:
      params.delaySeconds = String(part.delaySeconds);
      break;
    case CubeType.timerA:
    case CubeType.timerB:
      params.timerAddSeconds = String(part.timerAddSeconds);
      params.timerSubSeconds = String(part.timerSubSeconds);
      if (part.cubeType === CubeType.timerA) params.timerSendSeconds = String(part.timerSendSeconds);
      else params.timerInitialSeconds = String(part.timerInitialSeconds);
      break;
    case CubeType.textEffect:
      params.textEffect = part.textEffect;
      break;
    case CubeType.soundA:
    case CubeType.soundB:
      params.soundEffect = part.soundEffect;
      break;
    case CubeType.transferGate:
    case CubeType.teleporter:
      params.teleportNum = String(part.teleportNum);
      break;
    case CubeType.floatingMine:
      params.mineDirection = part.mineDirection;
      params.mineReturnTime = String(part.mineReturnTime);
      params.mineDistance = String(part.mineDistance);
      break;
    case CubeType.actionArea:
      params.actionType = part.actionType;
      break;
  }

  return {
    name: part.name,
    cubeType: part.cubeType,
    description: part.description,
    tags: Object.keys(part.tags).sort(),
    isVisible: part.isVisible,
    isTouchable: part.isTouchable,
    isAccessible: part.isAccessible,
    isConnectEnabled: part.isConnectEnabled,
    connects: sortConnectRows(part.connects).map((row) => ({
      rowId: row.id,
      type: row.type,
      channel: String(row.channel),
      label: row.label,
      order: row.order,
    })),
    ...params,
  };
}

export function parseNumberInput(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return Number.NaN;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : Number.NaN;
}

/**
 * フォーム値から checkPart に渡す候補オブジェクトを組み立てる。
 * 現在の cubeType に属する固有パラメータだけを付与し、旧種別の値は残さない。
 */
export function buildCandidatePart(
  values: PartFormValues,
  meta: PartDraftMeta,
): Record<string, unknown> {
  const tags: Record<string, true> = {};
  for (const tag of values.tags) {
    if (tag === '' || tag !== tag.trim() || RESERVED_OBJECT_KEYS.has(tag)) continue;
    tags[tag] = true;
  }

  const connects: Record<string, ConnectRow> = {};
  for (const row of values.connects) {
    if (!row.rowId || RESERVED_OBJECT_KEYS.has(row.rowId)) continue;
    connects[row.rowId] = {
      type: row.type,
      channel: parseNumberInput(row.channel),
      label: row.label,
      order: row.order,
    };
  }

  const base: Record<string, unknown> = {
    id: meta.id,
    spaceId: meta.spaceId,
    name: values.name,
    description: values.description,
    tags,
    order: meta.order,
    isVisible: values.isVisible,
    isTouchable: values.isTouchable,
    isAccessible: values.isAccessible,
    isConnectEnabled: values.isConnectEnabled,
    x: meta.x,
    y: meta.y,
    connects,
    cubeType: values.cubeType,
  };

  switch (values.cubeType) {
    case CubeType.counter:
      base.targetCount = parseNumberInput(values.targetCount);
      break;
    case CubeType.delay:
      base.delaySeconds = parseNumberInput(values.delaySeconds);
      break;
    case CubeType.timerA:
    case CubeType.timerB:
      base.timerAddSeconds = parseNumberInput(values.timerAddSeconds);
      base.timerSubSeconds = parseNumberInput(values.timerSubSeconds);
      if (values.cubeType === CubeType.timerA) base.timerSendSeconds = parseNumberInput(values.timerSendSeconds);
      else base.timerInitialSeconds = parseNumberInput(values.timerInitialSeconds);
      break;
    case CubeType.textEffect:
      base.textEffect = values.textEffect;
      break;
    case CubeType.soundA:
    case CubeType.soundB:
      base.soundEffect = values.soundEffect;
      break;
    case CubeType.transferGate:
    case CubeType.teleporter:
      base.teleportNum = parseNumberInput(values.teleportNum);
      break;
    case CubeType.floatingMine:
      base.mineDirection = values.mineDirection;
      base.mineReturnTime = parseNumberInput(values.mineReturnTime);
      base.mineDistance = parseNumberInput(values.mineDistance);
      break;
    case CubeType.actionArea:
      base.actionType = values.actionType;
      break;
  }

  return base;
}

/** react-hook-form 用に checkPart（partSchema）を接続するカスタム Resolver。 */
export function createPartFormResolver(meta: PartDraftMeta): Resolver<PartFormValues> {
  return (values) => {
    const checked = checkPart(buildCandidatePart(values, meta));
    if (checked.ok) {
      return { values, errors: {} };
    }

    const errors: FieldErrors<PartFormValues> = {};
    const recordErrors = errors as Record<string, unknown>;
    const rowIndexById = new Map<string, number>();
    values.connects.forEach((row, idx) => rowIndexById.set(row.rowId, idx));

    for (const issue of checked.issues) {
      const first = issue.path[0];
      const fieldError: FieldError = {
        type: issue.rule ?? 'validation',
        message: issue.message,
      };

      if (first === 'connects') {
        if (issue.path.length === 1) {
          const existing = (recordErrors.connects as Record<string, unknown> | undefined) ?? [];
          if (!('message' in existing)) {
            (existing as { message?: string; type?: string; root?: FieldError }).message = issue.message;
            (existing as { type?: string }).type = fieldError.type;
            (existing as { root?: FieldError }).root = fieldError;
          }
          recordErrors.connects = existing;
        } else if (typeof issue.path[1] === 'string') {
          const idx = rowIndexById.get(issue.path[1]);
          const prop = issue.path[2];
          if (idx !== undefined && typeof prop === 'string') {
            const list =
              (recordErrors.connects as Array<Record<string, FieldError>> | undefined) ?? [];
            const rowErrs = list[idx] ?? {};
            if (!rowErrs[prop]) rowErrs[prop] = fieldError;
            list[idx] = rowErrs;
            recordErrors.connects = list;
          }
        }
        continue;
      }

      if (typeof first === 'string' && !recordErrors[first]) {
        recordErrors[first] = fieldError;
      }
    }

    return { values: {}, errors };
  };
}

/**
 * キューブ種別変更時のフォーム値遷移。
 * - タイマー A⇔B の間だけタイマー秒数を引き継ぎ、その他は新しい種別の既定値へ置き換える。
 * - 新しい種別で選べないコネクト種別は、その方向の先頭の選択肢へ置き換える。
 * - 送信できない種別への変更では、置換が必要な行を未使用の受信種別へ移す。空きがなければ行を除く。
 * - 新規作成時のみ、未編集の表示・初期無効を判定エリアの既定値に合わせる。
 */
export function applyCubeTypeTransition(
  current: PartFormValues,
  nextCubeType: CubeTypeId,
  options: {
    readonly mode: 'create' | 'edit';
    readonly visibleDirty?: boolean;
    readonly isConnectEnabledDirty?: boolean;
  },
): PartFormValues {
  if (current.cubeType === nextCubeType) return current;

  const preserveTimer = isTimerCube(current.cubeType) && isTimerCube(nextCubeType);
  const nextParams = applyCubeDefaultsToFormParams(nextCubeType);
  if (preserveTimer) {
    nextParams.timerAddSeconds = current.timerAddSeconds;
    nextParams.timerSubSeconds = current.timerSubSeconds;
    if (nextCubeType === CubeType.timerA) nextParams.timerSendSeconds = current.timerInitialSeconds;
    else nextParams.timerInitialSeconds = current.timerSendSeconds;
  }

  if ((current.cubeType === CubeType.teleporter || current.cubeType === CubeType.transferGate)
      && (nextCubeType === CubeType.teleporter || nextCubeType === CubeType.transferGate)) {
    nextParams.teleportNum = current.teleportNum;
  }

  const sendOptions = getSelectableSendOptions(nextCubeType);
  const receiveOptions = getSelectableReceiveOptions(nextCubeType);
  const validTypes = new Set<ConnectTypeId>([...sendOptions, ...receiveOptions]);
  const usedReceives = new Set(
    current.connects.map((row) => row.type).filter((type) => receiveOptions.includes(type)),
  );
  const connects = current.connects.flatMap((row) => {
    if (validTypes.has(row.type)) return [row];
    if (sendOptions.length > 0) {
      const type = (isSendType(row.type) ? sendOptions : receiveOptions)[0];
      return type === undefined ? [] : [{ ...row, type }];
    }
    const receive = receiveOptions.find((type) => !usedReceives.has(type));
    if (receive === undefined) return [];
    usedReceives.add(receive);
    return [{ ...row, type: receive }];
  });

  const area = CUBE_TYPES[nextCubeType].area;
  const isVisible =
    options.mode === 'create' && !options.visibleDirty ? !area : current.isVisible;
  const isConnectEnabled =
    options.mode === 'create' && !options.isConnectEnabledDirty ? !area : current.isConnectEnabled;

  return {
    ...current,
    cubeType: nextCubeType,
    isVisible,
    isConnectEnabled,
    connects,
    ...nextParams,
  };
}

/**
 * コネクト行を追加するときの提案種別。
 * 送信数が種別の上限未満なら未使用の送信種別（なければ先頭）を、
 * 送信行を追加できなければ未使用の受信種別を提案する。受信も使い切っていれば null。
 */
export function suggestNextConnectType(
  cubeType: CubeTypeId,
  existingRows: readonly Pick<ConnectRowFormValue, 'type'>[],
): ConnectTypeId | null {
  const sendOptions = getSelectableSendOptions(cubeType);
  const receiveOptions = getSelectableReceiveOptions(cubeType);
  const maxSend = CUBE_TYPES[cubeType].maxSend;
  const sendCount = existingRows.filter((r) => isSendType(r.type)).length;
  const used = new Set<ConnectTypeId>(existingRows.map((r) => r.type));

  const firstSend = sendOptions[0];
  if (sendCount < maxSend && firstSend !== undefined) {
    return sendOptions.find((t) => !used.has(t)) ?? firstSend;
  }
  return receiveOptions.find((t) => !used.has(t)) ?? null;
}

/** 末尾に新しいコネクト行を追加するための order キーを返す。 */
export function appendConnectRowOrder(
  rows: readonly Pick<ConnectRowFormValue, 'order'>[],
): { readonly updatedOrders: string[] | null; readonly newOrder: string } {
  if (rows.length === 0) {
    return { updatedOrders: null, newOrder: keyBetween(null, null) };
  }
  const allValid = rows.every((r) => isOrderKey(r.order));
  const last = rows[rows.length - 1]!;
  if (allValid && rows.every((r, i) => i === 0 || rows[i - 1]!.order < r.order)) {
    return { updatedOrders: null, newOrder: keyBetween(last.order, null) };
  }
  const reindexed = keysBetween(null, null, rows.length + 1);
  return {
    updatedOrders: reindexed.slice(0, rows.length),
    newOrder: reindexed[rows.length]!,
  };
}

/**
 * コネクト行を並び替え、移動した行の order だけを最小限に更新して返す。
 * 既存キーに同値衝突や不正値がある場合も安全に復旧する。
 */
export function moveConnectRowWithOrders(
  rows: readonly ConnectRowFormValue[],
  fromIndex: number,
  toIndex: number,
): ConnectRowFormValue[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= rows.length ||
    toIndex >= rows.length ||
    fromIndex === toIndex
  ) {
    return [...rows];
  }

  const next = [...rows];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return [...rows];
  next.splice(toIndex, 0, moved);

  const othersValid = next.every((r, i) => i === toIndex || isOrderKey(r.order));
  if (!othersValid) {
    const fresh = keysBetween(null, null, next.length);
    return next.map((row, idx) => ({ ...row, order: fresh[idx]! }));
  }

  const left = toIndex > 0 ? next[toIndex - 1]! : null;
  const right = toIndex + 1 < next.length ? next[toIndex + 1]! : null;

  if ((!left || !right || left.order < right.order)) {
    const newOrder = keyBetween(left?.order ?? null, right?.order ?? null);
    next[toIndex] = { ...moved, order: newOrder };
    return next;
  }

  // 同値衝突が起きている場合のみ全行を詰め直す
  const fresh = keysBetween(null, null, next.length);
  return next.map((row, idx) => ({ ...row, order: fresh[idx]! }));
}

/** そのスペースの最小の空きチャンネルを返す。空きがなければ null。 */
export function getRecommendedAvailableChannel(spaceParts: readonly Part[]): number | null {
  return nextAvailableChannel(spaceParts);
}

/** 同じパーツの既存行で使われている有効なチャンネル番号を重複なく出現順で返す。 */
export function getRecentPartChannels(
  rows: readonly Pick<ConnectRowFormValue, 'channel'>[],
): number[] {
  const seen = new Set<number>();
  const result: number[] = [];
  for (const row of rows) {
    const num = parseNumberInput(row.channel);
    if (
      !Number.isInteger(num) ||
      num < CHANNEL_RANGE.min ||
      num > CHANNEL_RANGE.max ||
      seen.has(num)
    ) {
      continue;
    }
    seen.add(num);
    result.push(num);
  }
  return result;
}

export function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const piece of raw.split(/[,、，]/)) {
    const trimmed = piece.trim();
    if (trimmed === '' || RESERVED_OBJECT_KEYS.has(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

/**
 * フォームを開いた時点の basePart と保存候補 draftPart を比較し、
 * 利用者が変更した項目だけの FieldEdit 列を返す（3.2 の欄単位後勝ち）。
 * 種別変更で latestPart に別種別の固有パラメータが残っている場合も削除する。
 */
export function computePartEdits(
  basePart: Part,
  draftPart: Part,
  latestPart?: Part,
): FieldEdit[] {
  const edits = diffParts(basePart, draftPart);
  if (draftPart.cubeType !== basePart.cubeType && latestPart) {
    const validParamKeys = new Set(Object.keys(defaultCubeParams(draftPart.cubeType)));
    const removedKeys = new Set(
      edits
        .filter((e) => e.path.length === 1 && e.value === REMOVE)
        .map((e) => e.path[0]!),
    );
    const latestRec = latestPart as unknown as Record<string, unknown>;
    for (const optKey of OPTIONAL_CUBE_PARAM_KEYS) {
      if (
        !validParamKeys.has(optKey) &&
        !removedKeys.has(optKey) &&
        optKey in latestRec &&
        latestRec[optKey] !== undefined
      ) {
        edits.push({ path: [optKey], value: REMOVE });
      }
    }
  }
  return edits;
}

function fieldLabelForPath(topKey: string | undefined): string {
  switch (topKey) {
    case 'name':
      return 'パーツ名';
    case 'description':
      return '説明';
    case 'cubeType':
      return 'キューブ種別';
    case 'x':
    case 'y':
      return '座標';
    case 'order':
      return '並び順';
    case 'tags':
      return 'タグ';
    case 'connects':
      return 'コネクト設定';
    case 'isVisible':
    case 'isTouchable':
    case 'isAccessible':
    case 'isConnectEnabled':
      return '基本状態';
    default:
      return topKey && CUBE_PARAM_FIELD_KEYS.has(topKey) ? '固有パラメータ' : 'その他の項目';
  }
}

/** フォーム編集中に他クライアントが変えた項目の日本語要約を重複なく返す。 */
export function summarizeExternalPartChanges(basePart: Part, latestPart: Part): string[] {
  const edits = diffParts(basePart, latestPart);
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const edit of edits) {
    const label = fieldLabelForPath(edit.path[0]);
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels;
}

export interface ClassifiedPartIssues {
  readonly nameIssues: readonly PartIssue[];
  readonly paramIssues: ReadonlyMap<string, readonly PartIssue[]>;
  readonly rowIssues: ReadonlyMap<string, readonly PartIssue[]>;
  readonly connectListIssues: readonly PartIssue[];
  readonly tagIssues: readonly PartIssue[];
  readonly otherIssues: readonly PartIssue[];
}

/**
 * checkPart の検証エラーを画面上の 1 か所ずつへ振り分ける（重複描画を防ぐ）。
 */
export function classifyPartIssues(issues: readonly PartIssue[]): ClassifiedPartIssues {
  const nameIssues: PartIssue[] = [];
  const paramIssues = new Map<string, PartIssue[]>();
  const rowIssues = new Map<string, PartIssue[]>();
  const connectListIssues: PartIssue[] = [];
  const tagIssues: PartIssue[] = [];
  const otherIssues: PartIssue[] = [];

  for (const issue of issues) {
    const first = issue.path[0];
    if (first === 'name') {
      nameIssues.push(issue);
    } else if (typeof first === 'string' && CUBE_PARAM_FIELD_KEYS.has(first)) {
      const list = paramIssues.get(first) ?? [];
      list.push(issue);
      paramIssues.set(first, list);
    } else if (first === 'connects') {
      if (issue.path.length >= 2 && typeof issue.path[1] === 'string') {
        const rowId = issue.path[1];
        const list = rowIssues.get(rowId) ?? [];
        list.push(issue);
        rowIssues.set(rowId, list);
      } else {
        connectListIssues.push(issue);
      }
    } else if (first === 'tags') {
      tagIssues.push(issue);
    } else {
      otherIssues.push(issue);
    }
  }

  return {
    nameIssues,
    paramIssues,
    rowIssues,
    connectListIssues,
    tagIssues,
    otherIssues,
  };
}

/** 選択肢に表示しない種別（menuLabel === null）を既存行が持つときのラベル表示に使う。 */
export function formatConnectOptionDisplayLabel(
  cubeType: CubeTypeId,
  type: ConnectTypeId,
): string | undefined {
  if (isSelectableConnectType(cubeType, type)) return undefined;
  return getConnectLabel(type);
}
