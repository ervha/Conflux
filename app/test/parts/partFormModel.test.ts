import { describe, expect, it } from 'vitest';
import { keysBetween } from '@/data';
import { GRID_SIZE, nodeHeight } from '@/layout';
import { NODE } from '@/theme/dimensions';
import {
  CONNECT_TYPES,
  CUBE_TYPE_IDS,
  ConnectType,
  CubeType,
  checkPart,
  createPart,
  defaultCubeParams,
  getSendOptions,
  sortConnectRows,
} from '@/domain';
import {
  appendConnectRowOrder,
  applyCubeTypeTransition,
  buildCandidatePart,
  buildNewPartFormValues,
  buildNewPartMeta,
  classifyPartIssues,
  computeNewPartPosition,
  computePartEdits,
  createPartFormResolver,
  getRecentPartChannels,
  getRecommendedAvailableChannel,
  getSelectableReceiveOptions,
  getSelectableSendOptions,
  moveConnectRowWithOrders,
  parseTagsInput,
  partToFormValues,
  suggestNextConnectType,
  summarizeExternalPartChanges,
} from '@/parts';

describe('partFormModel (P07 純粋関数)', () => {
  it('すべてのキューブで編集用の表示名があるコネクト種別を選べる', () => {
    for (const cube of CUBE_TYPE_IDS) {
      const sends = getSelectableSendOptions(cube);
      const recvs = getSelectableReceiveOptions(cube);
      expect(sends.length > 0).toBe(cube !== CubeType.commonOther);
      expect(recvs.length).toBeGreaterThan(0);
      for (const t of [...sends, ...recvs]) {
        expect(CONNECT_TYPES[t].menuLabel).not.toBeNull();
      }
    }
  });

  it('新規パーツの既定値は createPart 準拠かつ送信 1 行 CH 1 である', () => {
    const basic = buildNewPartFormValues(CubeType.footSwitch, 'row-1');
    expect(basic.name).toBe('');
    expect(basic.isVisible).toBe(true);
    expect(basic.isTouchable).toBe(true);
    expect(basic.isAccessible).toBe(true);
    expect(basic.isConnectEnabled).toBe(true);
    expect(basic.connects).toHaveLength(1);
    expect(basic.connects[0]!.type).toBe(getSendOptions(CubeType.footSwitch)[0]);
    expect(basic.connects[0]!.channel).toBe('1');

    const area = buildNewPartFormValues(CubeType.touchArea, 'row-2');
    expect(area.isVisible).toBe(false);
    expect(area.isTouchable).toBe(true);
    expect(area.isAccessible).toBe(true);
    expect(area.isConnectEnabled).toBe(false);
    expect(area.connects[0]!.type).toBe(getSendOptions(CubeType.touchArea)[0]);
  });

  describe('computeNewPartPosition', () => {
    const part = createPart({
      id: 'p1',
      spaceId: 's1',
      cubeType: CubeType.commonOther,
      order: 'V',
      name: 'P1',
    });

    it('盤面が空なら基準座標を返す', () => {
      expect(computeNewPartPosition([], part)).toEqual({ x: 100, y: 100 });
    });

    it('連続追加したパーツの矩形が互いに重ならない', () => {
      const existingParts = [part];
      for (let i = 0; i < 3; i++) {
        const pos = computeNewPartPosition(existingParts, part);
        for (const existing of existingParts) {
          expect(
            pos.x + NODE.width <= existing.x ||
            existing.x + NODE.width <= pos.x ||
            pos.y + nodeHeight(part) <= existing.y ||
            existing.y + nodeHeight(existing) <= pos.y,
          ).toBe(true);
        }
        existingParts.push({ ...part, ...pos });
      }
    });

    it('既存パーツと新規パーツの両方で説明による高さの違いを判定する', () => {
      const described = { ...part, description: '説明' };
      const above = { ...part, y: 100 - nodeHeight(part) };
      const below = { ...part, y: 100 + nodeHeight(part) };

      expect(computeNewPartPosition([above], part)).toEqual({ x: 100, y: 100 });
      expect(computeNewPartPosition([{ ...above, description: described.description }], part).y)
        .toBeGreaterThanOrEqual(above.y + nodeHeight(described));
      expect(computeNewPartPosition([below], part)).toEqual({ x: 100, y: 100 });
      expect(computeNewPartPosition([below], described).x).toBeGreaterThanOrEqual(below.x + NODE.width);
    });

    it('従来の500候補がすべて埋まっていても右側の空きを返す', () => {
      const existingParts = Array.from({ length: 500 }, (_, step) => ({
        ...part,
        x: 100 + Math.floor(step / 10) * 320 + (step % 10) * GRID_SIZE,
        y: 100 + (step % 10) * GRID_SIZE,
      }));

      const pos = computeNewPartPosition(existingParts, part);

      expect(pos.x).toBeGreaterThan(100 + 49 * 320 + 9 * GRID_SIZE);
      for (const existing of existingParts) {
        expect(
          existing.x + NODE.width <= pos.x ||
          existing.y + nodeHeight(existing) <= pos.y ||
          pos.y + nodeHeight(part) <= existing.y,
        ).toBe(true);
      }
    });
  });

  it('applyCubeTypeTransition は固有パラメータを切り替え、タイマー間のみ秒数を残し、不可コネクト種別を置換する', () => {
    const delayForm = partToFormValues({
      ...createPart({
        id: 'p1',
        spaceId: 's1',
        cubeType: CubeType.delay,
        order: 'V',
        name: '遅延',
      }),
      delaySeconds: 12,
      connects: {
        r1: { type: ConnectType.sendDelayElapsed, channel: 1, label: '送信', order: 'V' },
        r2: { type: ConnectType.receiveDelay, channel: 2, label: '受信', order: 'W' },
      },
    });

    const toCounter = applyCubeTypeTransition(delayForm, CubeType.counter, { mode: 'edit' });
    expect(toCounter.cubeType).toBe(CubeType.counter);
    expect(toCounter.targetCount).toBe(String(defaultCubeParams(CubeType.counter).targetCount));
    expect(toCounter.connects).toHaveLength(2);
    expect(toCounter.connects[0]!.type).toBe(ConnectType.sendCountReached);
    expect(toCounter.connects[1]!.type).toBe(ConnectType.incrementCount);

    const candidate = buildCandidatePart(toCounter, {
      id: 'p1',
      spaceId: 's1',
      order: 'V',
      x: 100,
      y: 100,
    });
    expect('delaySeconds' in candidate).toBe(false);
    expect(checkPart(candidate).ok).toBe(true);

    // タイマー A -> タイマー B は秒数を維持する
    const timerAForm = partToFormValues({
      ...createPart({
        id: 't1',
        spaceId: 's1',
        cubeType: CubeType.timerA,
        order: 'V',
        name: 'タイマー',
      }),
      timerSendSeconds: 75,
      timerAddSeconds: 9,
      timerSubSeconds: 3,
      connects: {
        r1: { type: ConnectType.timerStart, channel: 1, label: '', order: 'V' },
        r2: { type: ConnectType.sendTimerExpire, channel: 2, label: '', order: 'W' },
      },
    });
    const toTimerB = applyCubeTypeTransition(timerAForm, CubeType.timerB, { mode: 'edit' });
    expect(toTimerB.timerInitialSeconds).toBe('75');
    expect(toTimerB.timerAddSeconds).toBe('9');
    expect(toTimerB.timerSubSeconds).toBe('3');
    expect(toTimerB.connects[0]!.type).toBe(ConnectType.timerStart);
    expect(toTimerB.connects[1]!.type).toBe(ConnectType.sendTimerExpire);

    // タイマー B -> アクション判定エリアはタイマー専用受信を先頭受信種別に置き換え、行を残す
    const toActionArea = applyCubeTypeTransition(toTimerB, CubeType.actionArea, { mode: 'edit' });
    expect(toActionArea.connects).toHaveLength(2);
    expect(toActionArea.connects[0]!.type).toBe(getSelectableReceiveOptions(CubeType.actionArea)[0]);
    expect(toActionArea.connects[1]!.type).toBe(getSelectableSendOptions(CubeType.actionArea)[0]);
  });

  it.each([
    [CubeType.teleporter, CubeType.transferGate],
    [CubeType.transferGate, CubeType.teleporter],
  ])('%s から %s に変更しても連動番号を維持する', (from, to) => {
    const form = partToFormValues({
      ...createPart({ id: 'p1', spaceId: 's1', cubeType: from, order: 'V' }),
      teleportNum: 8,
    });
    expect(applyCubeTypeTransition(form, to, { mode: 'edit' })).toMatchObject({
      cubeType: to,
      teleportNum: '8',
    });
  });

  it('共通/その他へ変更すると使われていない受信種別に送信行のチャンネルを引き継ぐ', () => {
    const form = buildNewPartFormValues(CubeType.footSwitch, 'send');
    form.connects.push({ rowId: 'enable', type: ConnectType.enable, channel: '2', label: '', order: 'W' });
    const converted = applyCubeTypeTransition(form, CubeType.commonOther, { mode: 'edit' });

    expect(buildNewPartFormValues(CubeType.commonOther).connects).toEqual([]);
    expect(converted.connects.map(({ type, channel }) => [type, channel])).toEqual([
      [ConnectType.disable, '1'],
      [ConnectType.enable, '2'],
    ]);
  });

  it('suggestNextConnectType は送信上限未満で送信を、上限後は未使用受信を提案する', () => {
    expect(suggestNextConnectType(CubeType.footSwitch, [])).toBe(ConnectType.sendOn);
    expect(
      suggestNextConnectType(CubeType.footSwitch, [{ type: ConnectType.sendOn }]),
    ).toBe(ConnectType.sendOff);
    expect(
      suggestNextConnectType(CubeType.footSwitch, [
        { type: ConnectType.sendOn },
        { type: ConnectType.sendOff },
      ]),
    ).toBe(ConnectType.turnOn);

    expect(
      suggestNextConnectType(CubeType.logicAnd, [{ type: ConnectType.sendLogicSatisfied }]),
    ).toBe(ConnectType.receiveCond1);
    expect(
      suggestNextConnectType(CubeType.logicAnd, [
        { type: ConnectType.sendLogicSatisfied },
        { type: ConnectType.receiveCond1 },
      ]),
    ).toBe(ConnectType.receiveCond2);
    expect(
      suggestNextConnectType(CubeType.logicAnd, [
        { type: ConnectType.sendLogicSatisfied },
        { type: ConnectType.receiveCond1 },
        { type: ConnectType.receiveCond2 },
      ]),
    ).toBe(ConnectType.enable);
  });

  it('空きチャンネル推奨はスペース未使用最小値を返し、直近チャンネルは同パーツ既存行から返す', () => {
    const p1 = {
      ...createPart({ id: 'p1', spaceId: 's1', cubeType: CubeType.commonOther, order: 'V', name: 'P1' }),
      connects: {
        r1: { type: ConnectType.sendActionInteract, channel: 1, label: '', order: 'V' },
        r2: { type: ConnectType.show, channel: 2, label: '', order: 'W' },
      },
    };
    const p2 = {
      ...createPart({ id: 'p2', spaceId: 's1', cubeType: CubeType.commonOther, order: 'W', name: 'P2' }),
      connects: {
        r1: { type: ConnectType.show, channel: 4, label: '', order: 'V' },
      },
    };
    expect(getRecommendedAvailableChannel([p1, p2])).toBe(3);

    expect(
      getRecentPartChannels([
        { channel: '10' },
        { channel: '0' },
        { channel: '5' },
        { channel: '10' },
        { channel: '1000' },
        { channel: '2' },
      ]),
    ).toEqual([10, 5, 2]);
  });

  it('行の追加・並び替えは最小限の order 更新を行い、既存順序を崩さない', () => {
    const orders = keysBetween(null, null, 3);
    const rows = [
      { rowId: 'r1', type: ConnectType.sendActionInteract, channel: '1', label: '', order: orders[0]! },
      { rowId: 'r2', type: ConnectType.show, channel: '2', label: '', order: orders[1]! },
      { rowId: 'r3', type: ConnectType.enable, channel: '3', label: '', order: orders[2]! },
    ];

    const appended = appendConnectRowOrder(rows);
    expect(appended.updatedOrders).toBeNull();
    expect(appended.newOrder > orders[2]!).toBe(true);

    const moved = moveConnectRowWithOrders(rows, 2, 0);
    expect(moved.map((r) => r.rowId)).toEqual(['r3', 'r1', 'r2']);
    // 動かしていない r1・r2 の order は不変
    expect(moved[1]!.order).toBe(orders[0]);
    expect(moved[2]!.order).toBe(orders[1]);
    expect(moved[0]!.order < moved[1]!.order).toBe(true);

    const rebuilt = sortConnectRows(
      Object.fromEntries(moved.map((r) => [r.rowId, { ...r, channel: Number(r.channel) }])),
    );
    expect(rebuilt.map((r) => r.id)).toEqual(['r3', 'r1', 'r2']);
  });

  it('computePartEdits と summarizeExternalPartChanges が変更項目だけを扱う', () => {
    const base = {
      ...createPart({ id: 'p1', spaceId: 's1', cubeType: CubeType.delay, order: 'V', name: 'A' }),
      delaySeconds: 3,
      description: '初期説明',
    };
    const draft = { ...base, name: 'B' };
    expect(computePartEdits(base, draft)).toEqual([{ path: ['name'], value: 'B' }]);

    const latest = { ...base, description: '他クライアント更新' };
    expect(summarizeExternalPartChanges(base, latest)).toEqual(['説明']);
    expect(computePartEdits(base, draft, latest)).toEqual([{ path: ['name'], value: 'B' }]);
  });

  it('createPartFormResolver と classifyPartIssues が partSchema のエラーを重複なく割り当てる', async () => {
    const meta = buildNewPartMeta('s1');
    const resolver = createPartFormResolver(meta);
    const form = buildNewPartFormValues(CubeType.commonOther, 'r1');
    form.connects.push({
      rowId: 'r2',
      type: ConnectType.sendActionInteract,
      channel: '0',
      label: '',
      order: 'W',
    });

    const result = await resolver(form, undefined, {
      fields: {},
      shouldUseNativeValidation: false,
    });
    expect(Object.keys(result.errors).length).toBeGreaterThan(0);

    const checked = checkPart(buildCandidatePart(form, meta));
    expect(checked.ok).toBe(false);
    if (!checked.ok) {
      const classified = classifyPartIssues(checked.issues);
      expect(classified.nameIssues.map((i) => i.message)).toContain('パーツ名を入力してください。');
      expect(classified.connectListIssues.length).toBeGreaterThan(0);
      expect(classified.rowIssues.get('r2')?.length).toBeGreaterThan(0);
    }

    expect(parseTagsInput(' ギミック , 演出、ギミック , __proto__ ')).toEqual(['ギミック', '演出']);
  });
});
