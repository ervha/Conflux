// 段階4ローカルプレビュー用のプリセット回路（全 20 種キューブ構成 + 300 パーツ負荷確認用）。
import { checkKey, keysBetween, type CheckMap, type MemoMap } from '@/data';
import { ConnectType, CubeType, createPart, type ConnectRow, type ConnectTypeId, type CubeTypeId, type Part } from '@/domain';

export type PresetId = 'showcase' | 'dense-300' | 'sparse-300' | 'fanout-300' | 'empty';

export const PRESET_LABELS: Readonly<Record<PresetId, string>> = {
  showcase: '全20種サンプル (20パーツ)',
  'dense-300': '300パーツ・高密度配線 (891本)',
  'sparse-300': '300パーツ・直列チェーン (299本)',
  'fanout-300': '300パーツ・一斉配信 (ワイヤレス)',
  empty: '空のスペース (0パーツ)',
};

export interface PresetSeed {
  readonly spaceId: string;
  readonly name: string;
  readonly parts: readonly Part[];
  readonly memos: MemoMap;
  readonly checks: CheckMap;
}

type RowSpec = readonly [type: ConnectTypeId, channel: number, label?: string];

function buildConnects(partId: string, rows: readonly RowSpec[]): Record<string, ConnectRow> {
  const orders = keysBetween(null, null, rows.length);
  const connects: Record<string, ConnectRow> = {};
  rows.forEach(([type, channel, label = ''], i) => {
    connects[`${partId}-r${i}`] = {
      type,
      channel,
      label,
      order: orders[i]!,
    };
  });
  return connects;
}

function makePresetPart<C extends CubeTypeId>(
  spaceId: string,
  id: string,
  order: string,
  name: string,
  cubeType: C,
  x: number,
  y: number,
  rows: readonly RowSpec[],
  extra: Partial<Extract<Part, { cubeType: C }>> = {},
): Extract<Part, { cubeType: C }> {
  const base = createPart({ id, spaceId, name, cubeType, order, x, y });
  return {
    ...base,
    connects: buildConnects(id, rows),
    ...extra,
  };
}

function buildShowcaseSeed(spaceId: string): PresetSeed {
  const T = ConnectType;
  const C = CubeType;
  const orders = keysBetween(null, null, 20);

  const parts: Part[] = [
    makePresetPart(spaceId, 'p-btn', orders[0]!, '開始スイッチ', C.footSwitch, 40, 40, [
      [T.sendOn, 1, '扉を起動'],
      [T.sendOff, 2],
      [T.turnOff, 7, '達成通知'],
    ], { tags: { '入口': true } }),

    makePresetPart(spaceId, 'p-rnd', orders[1]!, 'ランダム分岐', C.random, 420, 0, [
      [T.receiveRandom, 1],
      [T.sendRandom, 3],
      [T.sendRandom, 4],
      [T.sendRandom, 5],
    ]),

    makePresetPart(spaceId, 'p-and', orders[2]!, '複合ゲート', C.logicAnd, 860, 40, [
      [T.receiveCond1, 3],
      [T.receiveCond2, 4],
      [T.sendLogicSatisfied, 6],
      [T.resetReceived, 20, '一括リセット'],
    ]),

    makePresetPart(spaceId, 'p-cnt', orders[3]!, '撃破カウンター', C.counter, 860, 420, [
      [T.incrementCount, 5],
      [T.sendCountReached, 7],
      [T.resetCount, 20],
    ], { targetCount: 3 }),

    makePresetPart(spaceId, 'p-dly', orders[4]!, '遅延ゲート', C.delay, 900, 740, [
      [T.receiveDelay, 6],
      [T.sendDelayElapsed, 9],
    ], { delaySeconds: 2, description: '上の複合ゲートと同一側曲線で接続' }),

    makePresetPart(spaceId, 'p-self', orders[5]!, '表示切替パーツ', C.commonOther, 1320, 700, [
      [T.show, 9],
    ], { isVisible: false }),

    makePresetPart(spaceId, 'p-timera', orders[6]!, '経過タイマーA', C.timerA, 420, 360, [
      [T.timerStart, 1],
      [T.sendTimerExpire, 11],
      [T.timerReset, 20],
    ], { timerSendSeconds: 10 }),

    makePresetPart(spaceId, 'p-timerb', orders[7]!, '制限タイマーB', C.timerB, 420, 680, [
      [T.timerStart, 2],
      [T.sendTimerExpire, 12],
      [T.timerReset, 20],
    ], { timerInitialSeconds: 8 }),

    makePresetPart(spaceId, 'p-txt', orders[8]!, 'クリア演出', C.textEffect, 860, 1060, [
      [T.playTextEffect, 11],
      [T.sendEffectEnd, 13],
    ], { textEffect: 'clear', tags: { '演出': true } }),

    makePresetPart(spaceId, 'p-se-a', orders[9]!, '正解サウンドA', C.soundA, 1320, 1060, [
      [T.playSoundEffect, 9],
      [T.sendEffectEnd, 14],
    ], { soundEffect: 'correct', tags: { '演出': true } }),

    makePresetPart(spaceId, 'p-se-b', orders[10]!, '歓声サウンドB', C.soundB, 420, 1020, [
      [T.playSoundEffect, 12],
      [T.sendEffectEnd, 15],
    ], { soundEffect: 'applause' }),

    makePresetPart(spaceId, 'p-decoy', orders[11]!, '案内メッセージ', C.messagePack, 1320, 40, [
      [T.showMessage, 13],
      [T.enable, 30],
      [T.sendActionInteract, 16],
    ], { description: '次の区画へ進めます' }),

    makePresetPart(spaceId, 'p-tp', orders[12]!, 'スペース内テレポーター', C.teleporter, 1740, 1020, [
      [T.enable, 14],
      [T.show, 30],
      [T.sendActionInteract, 17],
      [T.enableAccessible, 98, '未接続受信'],
    ], { teleportNum: 2 }),

    makePresetPart(spaceId, 'p-mine', orders[13]!, '巡回マイン', C.floatingMine, 1740, 640, [
      [T.enable, 15],
      [T.enableTouchable, 30],
      [T.disable, 20],
      [T.sendActionInteract, 30],
    ], { mineDirection: 'left_to_right', mineReturnTime: 3, mineDistance: 5, tags: { 'ギミック': true } }),

    makePresetPart(spaceId, 'p-touch', orders[14]!, '進入判定エリア', C.touchArea, 1740, 320, [
      [T.enable, 30],
      [T.sendActionInteract, 17],
    ]),

    makePresetPart(spaceId, 'p-action', orders[15]!, '調査アクションエリア', C.actionArea, 1740, 40, [
      [T.enable, 16],
      [T.sendActionInteract, 99, '未接続送信'],
    ], { actionType: 'attack' }),

    makePresetPart(spaceId, 'p-reset', orders[16]!, '全体リセット盤', C.footSwitchB, 40, 420, [
      [T.sendOn, 20, '全初期化'],
    ], { description: 'CH 020 はリセット系ワイヤレス（選択で表示）' }),

    makePresetPart(spaceId, 'p-access-switch', orders[17]!, 'アクセススイッチ', C.accessSwitch, 40, 740, []),
    makePresetPart(spaceId, 'p-arks-decoy', orders[18]!, 'アークスデコイ', C.arksDecoy, 1320, 360, []),
    makePresetPart(spaceId, 'p-transfer-gate', orders[19]!, '転移門', C.transferGate, 2180, 1020, []),
  ];

  const memos: MemoMap = {
    '1': '開始トリガー',
    '2': '停止・時間制限',
    '6': 'ゲート条件成立',
    '7': 'カウンター到達',
    '9': '遅延後に表示・SE再生',
    '20': '全体リセット (無線)',
    '30': 'エリア一斉有効 (無線)',
  };

  const checks: CheckMap = {
    [checkKey('p-btn', 'p-btn-r0')]: true,
    [checkKey('p-rnd', 'p-rnd-r0')]: true,
    [checkKey('p-and', 'p-and-r0')]: true,
  };

  return {
    spaceId,
    name: 'サンプル回路 (全20種)',
    parts,
    memos,
    checks,
  };
}

function buildScaleParts(kind: 'sparse' | 'dense' | 'fanout', count: number, spaceId: string): Part[] {
  const orders = keysBetween(null, null, count);
  const columns = Math.ceil(Math.sqrt(count));
  const columnGap = 380;
  const rowGap = 300;

  return Array.from({ length: count }, (_, i) => {
    const id = `scale-${kind}-${i}`;
    const row = Math.floor(i / columns);
    const col = i % columns;
    const orderedCol = row % 2 === 0 ? col : columns - 1 - col;
    const x = orderedCol * columnGap + ((i * 7) % 23);
    const y = row * rowGap + ((i * 11) % 31);

    const rows: RowSpec[] = [];
    let cubeType: CubeTypeId = CubeType.commonOther;
    let targetCount = 2;

    if (kind === 'fanout') {
      if (i === 0) {
        cubeType = CubeType.footSwitch;
        rows.push([ConnectType.sendOn, 1]);
      } else {
        cubeType = CubeType.counter;
        targetCount = 30;
        rows.push([ConnectType.incrementCount, 1]);
      }
    } else if (kind === 'sparse') {
      if (i === 0) {
        cubeType = CubeType.footSwitch;
      } else {
        cubeType = CubeType.textEffect;
        rows.push([ConnectType.playTextEffect, i]);
      }
      if (i < count - 1 && i + 1 <= 999) {
        rows.push([i === 0 ? ConnectType.sendOn : ConnectType.sendEffectEnd, i + 1]);
      }
    } else {
      const layer = Math.floor(i / 3);
      const lastLayer = Math.floor((count - 1) / 3);
      if (layer === 0) {
        cubeType = CubeType.footSwitch;
        rows.push([ConnectType.sendOn, layer + 1]);
      } else if (layer === lastLayer) {
        rows.push([ConnectType.show, layer]);
      } else {
        cubeType = CubeType.textEffect;
        rows.push([ConnectType.playTextEffect, layer], [ConnectType.sendEffectEnd, layer + 1]);
      }
    }

    const base = createPart({
      id,
      spaceId,
      name: `パーツ${i + 1}`,
      cubeType,
      order: orders[i]!,
      x,
      y,
    });

    const withConnects = { ...base, connects: buildConnects(id, rows) };
    if (withConnects.cubeType === CubeType.counter) {
      return { ...withConnects, targetCount };
    }
    return withConnects;
  });
}

export function buildPresetSeed(preset: PresetId, spaceId = `preview-${preset}`): PresetSeed {
  switch (preset) {
    case 'showcase':
      return buildShowcaseSeed(spaceId);
    case 'dense-300':
      return {
        spaceId,
        name: PRESET_LABELS['dense-300'],
        parts: buildScaleParts('dense', 300, spaceId),
        memos: {},
        checks: {},
      };
    case 'sparse-300':
      return {
        spaceId,
        name: PRESET_LABELS['sparse-300'],
        parts: buildScaleParts('sparse', 300, spaceId),
        memos: {},
        checks: {},
      };
    case 'fanout-300':
      return {
        spaceId,
        name: PRESET_LABELS['fanout-300'],
        parts: buildScaleParts('fanout', 300, spaceId),
        memos: { '1': '一斉カウント (無線)' },
        checks: {},
      };
    case 'empty':
      return {
        spaceId,
        name: PRESET_LABELS.empty,
        parts: [],
        memos: {},
        checks: {},
      };
  }
}
