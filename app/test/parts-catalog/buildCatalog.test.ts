import { describe, expect, it } from 'vitest';
import {
  ACTION_TYPES,
  CONNECT_TYPE_IDS,
  CONNECT_TYPES,
  createPart,
  CUBE_CATEGORIES,
  CUBE_CATEGORY_IDS,
  CUBE_TYPE_IDS,
  CUBE_TYPES,
  CubeType,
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
import {
  buildCategoryGroups,
  buildConnectTypeCatalog,
  buildPartCatalog,
  countByVerificationStatus,
  PART_SUPPLEMENTS,
  summarizeVerificationStatus,
  VERIFICATION_ASPECT_ORDER,
  type VerificationAspectKey,
  type VerificationRecord,
} from '@/parts-catalog';

describe('buildPartCatalog', () => {
  const catalog = buildPartCatalog();

  it('段階1定義の全16種のキューブ種別を同じ順序で生成する', () => {
    expect(catalog).toHaveLength(16);
    expect(catalog.map((p) => p.id)).toEqual(CUBE_TYPE_IDS);
  });

  it('各パーツの基本定義・送受信選択肢・初期状態が domain の定義と一致する', () => {
    for (const entry of catalog) {
      const def = CUBE_TYPES[entry.id];
      const template = createPart({
        id: 'test',
        spaceId: 'test',
        cubeType: entry.id,
        order: 'a',
      });

      expect(entry.label).toBe(def.label);
      expect(entry.category).toBe(def.category);
      expect(entry.categoryLabel).toBe(CUBE_CATEGORIES[def.category].label);
      expect(entry.maxSend).toBe(def.maxSend);
      expect(entry.maxReceive).toBe(def.maxReceive);
      expect(entry.touchableSupported).toBe(def.touchableSupported);
      expect(entry.accessibleSupported).toBe(def.accessibleSupported);
      expect(entry.isArea).toBe(def.area);
      expect(entry.initialStates).toEqual({
        isVisible: template.isVisible,
        initialDisabled: template.initialDisabled,
        isTouchable: template.isTouchable,
        isAccessible: template.isAccessible,
      });

      expect(entry.sendOptions.map((o) => o.id)).toEqual(getSendOptions(entry.id));
      expect(entry.allReceiveOptions.map((o) => o.id)).toEqual(getReceiveOptions(entry.id));

      const specificIds = entry.specificReceiveOptions.map((o) => o.id);
      const commonIds = entry.commonReceiveOptions.map((o) => o.id);
      expect(new Set([...specificIds, ...commonIds]).size).toBe(
        specificIds.length + commonIds.length,
      );
      expect(new Set([...specificIds, ...commonIds])).toEqual(
        new Set(entry.allReceiveOptions.map((o) => o.id)),
      );
    }
  });

  it('固有パラメータの範囲・選択肢・既定値が domain の定義と一致する', () => {
    for (const entry of catalog) {
      const defaults = defaultCubeParams(entry.id) as Record<string, unknown>;
      expect(entry.parameters.map((p) => p.key)).toEqual(Object.keys(defaults));

      for (const param of entry.parameters) {
        if (param.kind === 'number') {
          const def = NUMBER_PARAMS[param.key as NumberParamKey];
          expect(param.min).toBe(def.min);
          expect(param.max).toBe(def.max);
          expect(param.defaultValue).toBe(def.defaultValue);
          expect(param.unit).toBe(def.unit);
          expect(param.affectsSimulation).toBe(def.affectsSimulation);
        } else {
          expect(param.defaultId).toBe(defaults[param.key]);
          if (param.key === 'textEffect') {
            expect(param.options.map((o) => o.id)).toEqual(Object.keys(TEXT_EFFECTS));
          } else if (param.key === 'soundEffect') {
            const table = entry.id === CubeType.soundA ? SOUND_EFFECTS_A : SOUND_EFFECTS_B;
            expect(param.options.map((o) => o.id)).toEqual(Object.keys(table));
          } else if (param.key === 'mineDirection') {
            expect(param.options.map((o) => o.id)).toEqual(Object.keys(MINE_DIRECTIONS));
          } else if (param.key === 'actionType') {
            expect(param.options.map((o) => o.id)).toEqual(Object.keys(ACTION_TYPES));
          }
        }
      }
    }
  });

  it('現時点では実機確認済み（verified）が 0 件で、資料ベースと未確認のみで構成される', () => {
    for (const cubeId of CUBE_TYPE_IDS) {
      for (const aspect of VERIFICATION_ASPECT_ORDER) {
        expect(PART_SUPPLEMENTS[cubeId].verification[aspect].status).not.toBe('verified');
      }
    }

    const counts = countByVerificationStatus(catalog);
    expect(counts).toEqual({
      verified: 0,
      documented: 8,
      unverified: 8,
    });
  });

  it('buildCategoryGroups は全 5 分類を定義順で返す', () => {
    const groups = buildCategoryGroups(catalog);
    expect(groups.map((g) => g.category)).toEqual(CUBE_CATEGORY_IDS);
    expect(groups.reduce((sum, g) => sum + g.parts.length, 0)).toBe(16);
  });
});

describe('summarizeVerificationStatus', () => {
  const makeRecord = (
    statuses: Record<VerificationAspectKey, VerificationRecord['status']>,
  ): Readonly<Record<VerificationAspectKey, VerificationRecord>> => ({
    send: { status: statuses.send, note: 'send' },
    receive: { status: statuses.receive, note: 'receive' },
    params: { status: statuses.params, note: 'params' },
    behavior: { status: statuses.behavior, note: 'behavior' },
  });

  it('全観点が verified のときのみ verified を返す', () => {
    expect(
      summarizeVerificationStatus(
        makeRecord({ send: 'verified', receive: 'verified', params: 'verified', behavior: 'verified' }),
      ),
    ).toBe('verified');
  });

  it('1つでも unverified があれば unverified を返す', () => {
    expect(
      summarizeVerificationStatus(
        makeRecord({ send: 'verified', receive: 'documented', params: 'verified', behavior: 'unverified' }),
      ),
    ).toBe('unverified');
  });

  it('verified と documented が混在し unverified がないときは documented を返す', () => {
    expect(
      summarizeVerificationStatus(
        makeRecord({ send: 'verified', receive: 'documented', params: 'verified', behavior: 'documented' }),
      ),
    ).toBe('documented');
  });
});

describe('buildConnectTypeCatalog', () => {
  const connectCatalog = buildConnectTypeCatalog();

  it('段階1定義の全41種のコネクト種別を網羅する', () => {
    expect(connectCatalog).toHaveLength(41);
    expect(connectCatalog.map((c) => c.id)).toEqual(CONNECT_TYPE_IDS);
    expect(connectCatalog.filter((c) => c.direction === 'send')).toHaveLength(10);
    expect(connectCatalog.filter((c) => c.direction === 'receive')).toHaveLength(31);
  });

  it('menuLabel が null の 7 種は未採用・未確認として扱われる', () => {
    const unoffered = connectCatalog.filter((c) => !c.offeredInEditor);
    expect(unoffered).toHaveLength(7);
    for (const entry of unoffered) {
      expect(CONNECT_TYPES[entry.id].menuLabel).toBeNull();
      expect(entry.supportedCubeTypes).toHaveLength(0);
      expect(entry.verificationStatus).toBe('unverified');
    }

    const offered = connectCatalog.filter((c) => c.offeredInEditor);
    expect(offered).toHaveLength(34);
    for (const entry of offered) {
      expect(entry.supportedCubeTypes.length).toBeGreaterThan(0);
      expect(entry.verificationStatus).toBe('documented');
    }
  });
});
