import { describe, expect, it } from 'vitest';
import {
  ACTION_TYPES,
  CONNECT_TYPE_IDS,
  CONNECT_TYPES,
  ConnectType,
  type ConnectTypeId,
  CUBE_CATEGORIES,
  CUBE_TYPE_IDS,
  CUBE_TYPES,
  CubeCategory,
  CubeType,
  type CubeTypeId,
  formatChannel,
  getConnectLabel,
  getConnectMenuLabel,
  getConnectShortLabel,
  getCubesByCategory,
  getReceiveOptions,
  getSendOptions,
  isConnectTypeId,
  isCubeTypeId,
  isSendType,
  MINE_DIRECTIONS,
  SOUND_EFFECTS_A,
  SOUND_EFFECTS_B,
  TEXT_EFFECTS,
} from '@/domain';

const switches: readonly CubeTypeId[] = [CubeType.footSwitch, CubeType.footSwitchB, CubeType.accessSwitch];

const INTERNAL_ID = /^[a-z][a-z0-9_]*$/;

describe('内部 ID と表示名', () => {
  it('キューブ種別は 20 種、コネクト種別は 34 個', () => {
    expect(CUBE_TYPE_IDS).toHaveLength(20);
    expect(CONNECT_TYPE_IDS).toHaveLength(34);
    expect(Object.keys(CUBE_TYPES)).toEqual(CUBE_TYPE_IDS);
    expect(Object.keys(CONNECT_TYPES)).toEqual(CONNECT_TYPE_IDS);
  });

  it('内部 ID はすべて英小文字・数字・下線で、重複しない', () => {
    const tables: string[][] = [
      CUBE_TYPE_IDS,
      CONNECT_TYPE_IDS,
      Object.values(CubeCategory),
      Object.keys(TEXT_EFFECTS),
      Object.keys(SOUND_EFFECTS_A),
      Object.keys(SOUND_EFFECTS_B),
      Object.keys(MINE_DIRECTIONS),
      Object.keys(ACTION_TYPES),
    ];
    for (const ids of tables) {
      for (const id of ids) expect(id).toMatch(INTERNAL_ID);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('キューブ種別と分類の表示名は現行の値と同じで、重複しない（旧データの変換で逆引きできる）', () => {
    expect(CUBE_TYPES[CubeType.footSwitch].label).toBe('フットスイッチ');
    expect(CUBE_TYPES.timer_a.label).toBe('タイマーキューブ');
    expect(CUBE_TYPES.sound_a.label).toBe('サウンドキューブ');
    expect(CUBE_TYPES[CubeType.actionArea].label).toBe('アクション判定エリア');
    expect(CUBE_CATEGORIES[CubeCategory.timerSound].label).toBe('タイマー・演出キューブ');
    const labels = CUBE_TYPE_IDS.map((id) => CUBE_TYPES[id].label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('ID かどうかの判定は表示名を受け付けない', () => {
    expect(isCubeTypeId(CubeType.delay)).toBe(true);
    expect(isCubeTypeId('ディレイキューブ')).toBe(false);
    expect(isConnectTypeId(ConnectType.sendOn)).toBe(true);
    expect(isConnectTypeId('send_unknown')).toBe(false);
  });

  it('コネクト種別の表示名（一覧用・短い表示・選択肢用）', () => {
    expect(getConnectLabel(ConnectType.sendTimerExpire)).toBe('送信: タイマー達成時');
    expect(getConnectShortLabel(ConnectType.sendTimerExpire)).toBe('送信(タイマー達成)');
    // 現行では選択肢の文言が一覧用と違う
    expect(getConnectMenuLabel(ConnectType.sendTimerExpire)).toBe('送信: タイマー秒数達成時');
    expect(getConnectMenuLabel(ConnectType.enable)).toBe('動作: 有効化 (送受信を有効にする)');
  });

  it('送信かどうかは定義表の向きで決まり、現行の send / send_ の判定と一致する', () => {
    for (const id of CONNECT_TYPE_IDS) {
      expect(isSendType(id)).toBe(id.startsWith('send_'));
    }
  });

  it('チャンネル番号は表示のときだけ3桁に整形する', () => {
    expect(formatChannel(5)).toBe('005');
    expect(formatChannel(999)).toBe('999');
  });
});

describe('キューブ種別ごとの性質（現行の CubeType の関数と同じ）', () => {
  it('送信数の上限', () => {
    for (const id of CUBE_TYPE_IDS) {
      const expected = id === CubeType.random ? 5 : switches.includes(id) ? 2 : id === CubeType.commonOther ? 0 : 1;
      expect(CUBE_TYPES[id].maxSend, id).toBe(expected);
    }
  });

  it('受信数の上限（定義だけ。検証では使わない）', () => {
    const expected: Partial<Record<CubeTypeId, number>> = {
      [CubeType.logicAnd]: 2,
      [CubeType.counter]: 2,
      [CubeType.delay]: 7,
      [CubeType.random]: 7,
      [CubeType.timerA]: 3,
      [CubeType.timerB]: 3,
    };
    for (const id of CUBE_TYPE_IDS) expect(CUBE_TYPES[id].maxReceive, id).toBe(expected[id] ?? 8);
  });

  it('初期状態の接触・アクセスを設定できるキューブと、判定エリア', () => {
    const ids = (pred: (id: CubeTypeId) => boolean) => CUBE_TYPE_IDS.filter(pred);
    expect(ids((id) => !CUBE_TYPES[id].touchableSupported)).toEqual([CubeType.messagePack, CubeType.teleporter, CubeType.transferGate, CubeType.actionArea]);
    expect(ids((id) => CUBE_TYPES[id].accessibleSupported)).toEqual([
      ...switches,
      CubeType.commonOther,
      CubeType.arksDecoy,
      CubeType.messagePack,
      CubeType.teleporter,
      CubeType.transferGate,
    ]);
    expect(ids((id) => CUBE_TYPES[id].area)).toEqual([CubeType.touchArea, CubeType.actionArea]);
  });

  it('分類ごとの並び（現行の categorizedCubes）', () => {
    expect(getCubesByCategory()).toEqual([
      { category: CubeCategory.basic, cubes: [...switches, CubeType.commonOther] },
      {
        category: CubeCategory.logic,
        cubes: [CubeType.logicAnd, CubeType.counter, CubeType.delay, CubeType.random],
      },
      {
        category: CubeCategory.timerSound,
        cubes: [CubeType.timerA, CubeType.timerB, CubeType.textEffect, CubeType.soundA, CubeType.soundB],
      },
      { category: CubeCategory.gimmick, cubes: [CubeType.arksDecoy, CubeType.messagePack, CubeType.teleporter, CubeType.transferGate, CubeType.floatingMine] },
      { category: CubeCategory.area, cubes: [CubeType.touchArea, CubeType.actionArea] },
    ]);
  });
});

describe('選べる送信・受信の種別（現行の getSendOptions・getReceiveOptions と同じ）', () => {
  const T = ConnectType;
  const base = [T.enable, T.disable, T.show, T.hide];
  const touch = [T.enableTouchable, T.disableTouchable];
  const access = [T.enableAccessible, T.disableAccessible];
  const timer = [T.timerStop, T.timerAdd, T.timerSub, T.timerReset];

  const expected: Record<CubeTypeId, { send: ConnectTypeId[]; receive: ConnectTypeId[] }> = {
    [CubeType.footSwitch]: { send: [T.sendOn, T.sendOff], receive: [T.turnOn, ...base, ...touch, ...access, T.turnOff] },
    [CubeType.footSwitchB]: { send: [T.sendOn, T.sendOff], receive: [T.turnOn, ...base, ...touch, ...access, T.turnOff] },
    [CubeType.accessSwitch]: { send: [T.sendOn, T.sendOff], receive: [T.turnOn, ...base, ...touch, ...access, T.turnOff] },
    [CubeType.commonOther]: { send: [], receive: [...base, ...touch, ...access] },
    [CubeType.logicAnd]: {
      send: [T.sendLogicSatisfied],
      receive: [T.receiveCond1, T.receiveCond2, ...base, ...touch, T.resetReceived],
    },
    [CubeType.counter]: { send: [T.sendCountReached], receive: [T.incrementCount, ...base, ...touch, T.resetCount] },
    [CubeType.delay]: { send: [T.sendDelayElapsed], receive: [T.receiveDelay, ...base, ...touch] },
    [CubeType.random]: { send: [T.sendRandom], receive: [T.receiveRandom, ...base, ...touch] },
    [CubeType.timerA]: { send: [T.sendTimerExpire], receive: [T.timerStart, ...base, ...touch, ...timer] },
    [CubeType.timerB]: { send: [T.sendTimerExpire], receive: [T.timerStart, ...base, ...touch, ...timer] },
    [CubeType.textEffect]: { send: [T.sendEffectEnd], receive: [T.playTextEffect, ...base, ...touch] },
    [CubeType.soundA]: { send: [T.sendEffectEnd], receive: [T.playSoundEffect, ...base, ...touch] },
    [CubeType.soundB]: { send: [T.sendEffectEnd], receive: [T.playSoundEffect, ...base, ...touch] },
    [CubeType.arksDecoy]: { send: [T.sendActionInteract], receive: [...base, ...touch, ...access] },
    [CubeType.messagePack]: { send: [T.sendActionInteract], receive: [T.showMessage, ...base, ...access] },
    [CubeType.teleporter]: { send: [T.sendActionInteract], receive: [...base, ...access] },
    [CubeType.transferGate]: { send: [T.sendActionInteract], receive: [...base, ...access] },
    [CubeType.floatingMine]: { send: [T.sendActionInteract], receive: [...base, ...touch] },
    [CubeType.touchArea]: { send: [T.sendActionInteract], receive: [...base, ...touch] },
    [CubeType.actionArea]: { send: [T.sendActionInteract], receive: [...base] },
  };

  it.each(CUBE_TYPE_IDS)('%s', (cube) => {
    expect(getSendOptions(cube)).toEqual(expected[cube].send);
    expect(getReceiveOptions(cube)).toEqual(expected[cube].receive);
    for (const t of getSendOptions(cube)) expect(isSendType(t)).toBe(true);
    for (const t of getReceiveOptions(cube)) expect(isSendType(t)).toBe(false);
  });

  it('選択肢に出る種別にはすべて選択肢用の表示名がある', () => {
    const offered = new Set(CUBE_TYPE_IDS.flatMap((c) => [...getSendOptions(c), ...getReceiveOptions(c)]));
    for (const id of CONNECT_TYPE_IDS) {
      expect(CONNECT_TYPES[id].menuLabel !== null, id).toBe(offered.has(id));
    }
  });
});
