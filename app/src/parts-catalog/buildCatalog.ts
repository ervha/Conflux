import {
  ACTION_TYPES,
  CHOICE_PARAMS,
  CONNECT_TYPE_IDS,
  CONNECT_TYPES,
  ConnectType,
  type ConnectTypeId,
  createPart,
  CUBE_CATEGORIES,
  CUBE_CATEGORY_IDS,
  CUBE_TYPE_IDS,
  CUBE_TYPES,
  CubeType,
  type CubeTypeId,
  defaultCubeParams,
  getReceiveOptions,
  getSendOptions,
  MINE_DIRECTIONS,
  NUMBER_PARAMS,
  type NumberParamKey,
  SOUND_EFFECTS_A,
  SOUND_EFFECTS_B,
  TEXT_EFFECTS,
} from '@/domain';
import { PART_SUPPLEMENTS, VERIFICATION_ASPECT_ORDER } from './supplements';
import type {
  CategoryGroup,
  ChoiceOptionSpec,
  ConnectOptionSpec,
  ConnectTypeEntry,
  ParameterSpec,
  PartSpecEntry,
  VerificationAspectKey,
  VerificationCounts,
  VerificationRecord,
  VerificationStatus,
} from './types';

const COMMON_RECEIVE_SET: ReadonlySet<ConnectTypeId> = new Set(getReceiveOptions(CubeType.commonOther));

function isCatalogConnectType(id: ConnectTypeId): boolean {
  return id !== ConnectType.send && id !== ConnectType.receive;
}

function toConnectOption(id: ConnectTypeId): ConnectOptionSpec {
  const def = CONNECT_TYPES[id];
  return {
    id,
    label: def.label,
    shortLabel: def.shortLabel,
    menuLabel: def.menuLabel,
    basicState: def.basicState,
  };
}

function isNumberParamKey(key: string): key is NumberParamKey {
  return Object.hasOwn(NUMBER_PARAMS, key);
}

interface ChoiceParamDescriptor {
  readonly label: string;
  readonly affectsSimulation: boolean;
  readonly table: Readonly<Record<string, string>>;
}

function getChoiceDescriptor(cubeType: CubeTypeId, key: string): ChoiceParamDescriptor | null {
  switch (key) {
    case 'textEffect':
      return { ...CHOICE_PARAMS.textEffect, table: TEXT_EFFECTS };
    case 'soundEffect': {
      const table =
        cubeType === CubeType.soundA
          ? SOUND_EFFECTS_A
          : cubeType === CubeType.soundB
            ? SOUND_EFFECTS_B
            : null;
      if (!table) return null;
      return { ...CHOICE_PARAMS.soundEffect, table };
    }
    case 'mineDirection':
      return { ...CHOICE_PARAMS.mineDirection, table: MINE_DIRECTIONS };
    case 'actionType':
      return { ...CHOICE_PARAMS.actionType, table: ACTION_TYPES };
    default:
      return null;
  }
}

function deriveParameters(cubeType: CubeTypeId): ParameterSpec[] {
  const defaults = defaultCubeParams(cubeType) as Record<string, unknown>;
  const specs: ParameterSpec[] = [];

  for (const [key, rawDefault] of Object.entries(defaults)) {
    if (isNumberParamKey(key)) {
      const def = NUMBER_PARAMS[key];
      specs.push({
        kind: 'number',
        key,
        label: def.label,
        unit: def.unit,
        min: def.min,
        max: def.max,
        defaultValue: def.defaultValue,
        affectsSimulation: def.affectsSimulation,
      });
      continue;
    }

    const choice = getChoiceDescriptor(cubeType, key);
    if (!choice || typeof rawDefault !== 'string') {
      throw new Error(`未対応のキューブパラメータ定義です: ${cubeType}.${key}`);
    }

    const defaultLabel = choice.table[rawDefault];
    if (defaultLabel === undefined) {
      throw new Error(`未知の選択肢既定値です: ${cubeType}.${key}=${rawDefault}`);
    }

    const options: ChoiceOptionSpec[] = Object.entries(choice.table).map(([id, label]) => ({
      id,
      label,
    }));

    specs.push({
      kind: 'choice',
      key,
      label: choice.label,
      options,
      defaultId: rawDefault,
      defaultLabel,
      affectsSimulation: choice.affectsSimulation,
    });
  }

  return specs;
}

/** 4 観点の確認状態からパーツ全体の確認状態を集約する。 */
export function summarizeVerificationStatus(
  verification: Readonly<Record<VerificationAspectKey, VerificationRecord>>,
): VerificationStatus {
  const statuses = VERIFICATION_ASPECT_ORDER.map((aspect) => verification[aspect].status);
  if (statuses.every((s) => s === 'verified')) return 'verified';
  if (statuses.some((s) => s === 'unverified')) return 'unverified';
  return 'documented';
}

/** 段階 1 の定義（app/src/domain/）からすべてのパーツ仕様一覧を生成する。 */
export function buildPartCatalog(): PartSpecEntry[] {
  return CUBE_TYPE_IDS.map((cubeType) => {
    const def = CUBE_TYPES[cubeType];
    const supplement = PART_SUPPLEMENTS[cubeType];
    const templatePart = createPart({
      id: 'spec',
      spaceId: 'spec',
      cubeType,
      order: 'a',
    });

    const sendOptions = getSendOptions(cubeType).filter(isCatalogConnectType).map(toConnectOption);
    const allReceiveIds = getReceiveOptions(cubeType).filter(isCatalogConnectType);
    const specificReceiveOptions = allReceiveIds
      .filter((id) => !COMMON_RECEIVE_SET.has(id))
      .map(toConnectOption);
    const commonReceiveOptions = allReceiveIds
      .filter((id) => COMMON_RECEIVE_SET.has(id))
      .map(toConnectOption);
    const allReceiveOptions = allReceiveIds.map(toConnectOption);

    return {
      id: cubeType,
      label: def.label,
      category: def.category,
      categoryLabel: CUBE_CATEGORIES[def.category].label,
      maxSend: def.maxSend,
      maxReceive: def.maxReceive,
      touchableSupported: def.touchableSupported,
      accessibleSupported: def.accessibleSupported,
      isArea: def.area,
      initialStates: {
        isVisible: templatePart.isVisible,
        initialDisabled: templatePart.initialDisabled,
        isTouchable: templatePart.isTouchable,
        isAccessible: templatePart.isAccessible,
      },
      sendOptions,
      specificReceiveOptions,
      commonReceiveOptions,
      allReceiveOptions,
      parameters: deriveParameters(cubeType),
      role: supplement.role,
      usageNotes: supplement.usageNotes,
      verificationStatus: summarizeVerificationStatus(supplement.verification),
      verification: supplement.verification,
    };
  });
}

/** 分類順にパーツ一覧をまとめる。該当パーツがない分類は除外する。 */
export function buildCategoryGroups(parts: readonly PartSpecEntry[]): CategoryGroup[] {
  return CUBE_CATEGORY_IDS.map((category) => ({
    category,
    label: CUBE_CATEGORIES[category].label,
    parts: parts.filter((part) => part.category === category),
  })).filter((group) => group.parts.length > 0);
}

/** 段階 1 の定義（app/src/domain/）から仕様ページ用のコネクト種別一覧を生成する。 */
export function buildConnectTypeCatalog(): ConnectTypeEntry[] {
  const catalogIds = CONNECT_TYPE_IDS.filter(isCatalogConnectType);
  const supportedByConnect = new Map<ConnectTypeId, CubeTypeId[]>();
  for (const id of catalogIds) {
    supportedByConnect.set(id, []);
  }

  for (const cubeType of CUBE_TYPE_IDS) {
    const offered = new Set<ConnectTypeId>([
      ...getSendOptions(cubeType),
      ...getReceiveOptions(cubeType),
    ]);
    for (const connectId of offered) {
      supportedByConnect.get(connectId)?.push(cubeType);
    }
  }

  return catalogIds.map((id) => {
    const def = CONNECT_TYPES[id];
    const offeredInEditor = def.menuLabel !== null;
    return {
      id,
      direction: def.direction,
      label: def.label,
      shortLabel: def.shortLabel,
      menuLabel: def.menuLabel,
      basicState: def.basicState,
      offeredInEditor,
      supportedCubeTypes: supportedByConnect.get(id) ?? [],
      verificationStatus: offeredInEditor ? 'documented' : 'unverified',
    };
  });
}

/** 確認状態ごとの件数を集計する。 */
export function countByVerificationStatus(parts: readonly PartSpecEntry[]): VerificationCounts {
  let verified = 0;
  let documented = 0;
  let unverified = 0;
  for (const part of parts) {
    if (part.verificationStatus === 'verified') verified++;
    else if (part.verificationStatus === 'documented') documented++;
    else unverified++;
  }
  return { verified, documented, unverified };
}
