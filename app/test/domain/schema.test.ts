import { describe, expect, it } from 'vitest';
import {
  checkPart,
  ConnectType,
  CUBE_TYPE_IDS,
  CubeType,
  createPart,
  NUMBER_PARAMS,
  partSchema,
  partShapeSchema,
  sortConnectRows,
  spaceSchema,
  validatePart,
} from '@/domain';
import { part, rows } from './helpers';

function rulesOf(input: unknown) {
  const result = checkPart(input);
  return result.ok ? [] : result.issues.map((i) => i.rule);
}

describe('既定値', () => {
  it.each(CUBE_TYPE_IDS)('%s: 名前を付ければ既定値のまま検証を通る', (cubeType) => {
    const p = createPart({ id: 'p1', spaceId: 's1', order: 'a0', name: 'パーツ', cubeType });
    expect(validatePart(p)).toEqual([]);
  });

  it('判定エリアは非表示・初期無効で作る（現行どおり）', () => {
    const area = createPart({ id: 'p1', spaceId: 's1', order: 'a0', cubeType: CubeType.touchArea });
    expect(area.isVisible).toBe(false);
    expect(area.isConnectEnabled).toBe(false);
    const other = createPart({ id: 'p2', spaceId: 's1', order: 'a1', cubeType: CubeType.commonOther });
    expect(other.isVisible).toBe(true);
    expect(other.isConnectEnabled).toBe(true);
  });

  it('キューブ固有パラメータの既定値', () => {
    expect(part(CubeType.delay).delaySeconds).toBe(1);
    expect(part(CubeType.counter).targetCount).toBe(2);
    expect(part(CubeType.timerA)).toMatchObject({ timerSendSeconds: 60, timerAddSeconds: 5, timerSubSeconds: 5 });
    expect(part(CubeType.timerB)).toMatchObject({ timerInitialSeconds: 10, timerAddSeconds: 5, timerSubSeconds: 5 });
    expect(part(CubeType.timerB)).not.toHaveProperty('timerSendSeconds');
    expect(part(CubeType.textEffect).textEffect).toBe('goal');
    expect(part(CubeType.soundA).soundEffect).toBe('correct');
    expect(part(CubeType.soundB).soundEffect).toBe('cheer');
    expect(part(CubeType.teleporter).teleportNum).toBe(1);
    expect(part(CubeType.floatingMine)).toMatchObject({ mineDirection: 'none', mineReturnTime: 3, mineDistance: 5 });
    expect(part(CubeType.actionArea).actionType).toBe('none');
  });
});

describe('旧設定を含むパーツ', () => {
  it('旧 teleporter を連動番号付きのスペース内テレポーターとして読む', () => {
    const stored = { ...part(CubeType.teleporter), cubeType: 'teleporter', teleportNum: 8 };
    expect(partShapeSchema.parse(stored)).toMatchObject({
      cubeType: CubeType.teleporter,
      teleportNum: 8,
    });
  });

  it.each([
    [CubeType.messagePack, ConnectType.enableTouchable, ConnectType.showMessage, false],
    [CubeType.messagePack, ConnectType.disableTouchable, ConnectType.showMessage, false],
    [CubeType.arksDecoy, ConnectType.showMessage, ConnectType.enableTouchable, true],
  ] as const)('%s の旧受信 %s を読み込み時に無視する', (cubeType, legacy, supported, isTouchable) => {
    const stored = part(cubeType, {
      isTouchable: true,
      connects: rows([legacy, 1], [legacy, 2], [supported, 3]),
    });
    const expectedRows = { 3: stored.connects['3'] };

    expect(partShapeSchema.parse(stored)).toMatchObject({ isTouchable, connects: expectedRows });
    expect(partSchema.parse(stored).connects).toEqual(expectedRows);
    expect(Object.keys(stored.connects)).toEqual(['1', '2', '3']);
  });
});

describe('入力範囲', () => {
  const cases = [
    [CubeType.delay, 'delaySeconds'],
    [CubeType.counter, 'targetCount'],
    [CubeType.timerA, 'timerSendSeconds'],
    [CubeType.timerB, 'timerInitialSeconds'],
    [CubeType.timerA, 'timerAddSeconds'],
    [CubeType.timerB, 'timerSubSeconds'],
    [CubeType.teleporter, 'teleportNum'],
    [CubeType.transferGate, 'teleportNum'],
    [CubeType.floatingMine, 'mineReturnTime'],
    [CubeType.floatingMine, 'mineDistance'],
  ] as const;

  it.each(cases)('%s の %s は範囲の端を受け付け、外側と小数を拒む', (cubeType, key) => {
    const { min, max } = NUMBER_PARAMS[key];
    const at = (value: number) => partSchema.safeParse({ ...part(cubeType), [key]: value }).success;
    expect(at(min)).toBe(true);
    expect(at(max)).toBe(true);
    expect(at(min - 1)).toBe(false);
    expect(at(max + 1)).toBe(false);
    expect(at(min + 0.5)).toBe(false);
  });

  it('範囲の値は現行の画面と同じ（遅延 1〜300、目標 1〜30、タイマー 1〜600 など）', () => {
    expect(NUMBER_PARAMS.delaySeconds).toMatchObject({ min: 1, max: 300 });
    expect(NUMBER_PARAMS.targetCount).toMatchObject({ min: 1, max: 30 });
    expect(NUMBER_PARAMS.timerInitialSeconds).toMatchObject({ min: 1, max: 600 });
    expect(NUMBER_PARAMS.timerSendSeconds).toMatchObject({ min: 1, max: 600 });
    expect(NUMBER_PARAMS.teleportNum).toMatchObject({ min: 1, max: 10 });
    expect(NUMBER_PARAMS.mineReturnTime).toMatchObject({ min: 0, max: 10 });
    expect(NUMBER_PARAMS.mineDistance).toMatchObject({ min: 1, max: 30 });
  });

  it('範囲外のメッセージは項目名と範囲を示す', () => {
    expect(validatePart(part(CubeType.delay, { delaySeconds: 301 }))).toEqual([
      '「遅延時間」は 1〜300 の範囲で指定してください。',
    ]);
  });

  it('シミュレーションに影響しない項目に印がある（評価ドキュメント P01）', () => {
    const unused = Object.entries(NUMBER_PARAMS)
      .filter(([, def]) => !def.affectsSimulation)
      .map(([key]) => key);
    expect(unused).toEqual(['mineReturnTime', 'mineDistance']);
  });

  it('チャンネル番号は 1〜999 の整数。行ごとに現行と同じ文言で知らせる', () => {
    const p = part(CubeType.commonOther, {
      connects: rows([ConnectType.hide, 0], [ConnectType.show, 1000], [ConnectType.enable, 999]),
    });
    expect(validatePart(p)).toEqual([
      'チャンネル番号は 001〜999 の範囲で指定してください。',
      'チャンネル番号は 001〜999 の範囲で指定してください。',
    ]);
    expect(validatePart(part(CubeType.commonOther, { connects: rows([ConnectType.show, 1]) }))).toEqual([]);
  });

  it('チャンネル番号を3桁の文字列で持つ現行の形は受け付けない', () => {
    const p = part(CubeType.commonOther, {
      connects: { r1: { type: ConnectType.sendActionInteract, channel: '005' as unknown as number, label: '', order: 'a0' } },
    });
    expect(validatePart(p)).toEqual(['チャンネル番号は数値で指定してください。']);
  });
});

describe('キューブ種別とパラメータ（判別共用体）', () => {
  it('キューブ種別は内部 ID だけを受け付ける（表示名は不可）', () => {
    expect(validatePart({ ...part(CubeType.delay), cubeType: 'ディレイキューブ' })).toEqual([
      'キューブ種別が不明です。',
    ]);
  });

  it('コネクト種別は定義にあるものだけ', () => {
    const p = part(CubeType.commonOther, {
      connects: { r1: { type: 'send_unknown' as typeof ConnectType.sendActionInteract, channel: 1, label: '', order: 'a0' } },
    });
    expect(validatePart(p)).toEqual(['コネクト種別が不明です。']);
  });

  it('種別に関係のないパラメータは解析で取り除く（種別を変えたら使えない値は捨てる）', () => {
    const delay = part(CubeType.delay, { delaySeconds: 30 });
    const changed = partSchema.parse({ ...delay, cubeType: CubeType.counter, targetCount: 5 });
    expect(changed).toMatchObject({ cubeType: CubeType.counter, targetCount: 5 });
    expect(changed).not.toHaveProperty('delaySeconds');
  });

  it('種別に必要なパラメータがなければ拒む', () => {
    const delay = part(CubeType.delay);
    expect(partSchema.safeParse({ ...delay, cubeType: CubeType.counter }).success).toBe(false);
  });

  it('サウンドキューブA・B は自分の SE だけを選べる', () => {
    expect(partSchema.safeParse(part(CubeType.soundA, { soundEffect: 'quest_clear' })).success).toBe(true);
    expect(partSchema.safeParse({ ...part(CubeType.soundA), soundEffect: 'cheer' }).success).toBe(false);
    expect(partSchema.safeParse({ ...part(CubeType.soundB), soundEffect: 'correct' }).success).toBe(false);
  });

  it('選択式のパラメータは表示名を受け付けない', () => {
    expect(partSchema.safeParse({ ...part(CubeType.textEffect), textEffect: 'GOAL' }).success).toBe(false);
    expect(partSchema.safeParse({ ...part(CubeType.floatingMine), mineDirection: '移動しない' }).success).toBe(false);
    expect(partSchema.safeParse({ ...part(CubeType.actionArea), actionType: 'ジャンプ' }).success).toBe(false);
  });
});

describe('検証規則（現行の validatePart）', () => {
  it('パーツ名が空白だけなら知らせる', () => {
    expect(rulesOf(part(CubeType.commonOther, { name: '  ' }))).toEqual(['name_required']);
  });

  it('ランダムキューブは送信 5 行まで', () => {
    const sends = (n: number) => rows(...Array.from({ length: n }, (_, i) => [ConnectType.sendRandom, i + 1] as const));
    expect(validatePart(part(CubeType.random, { connects: sends(5) }))).toEqual([]);
    expect(validatePart(part(CubeType.random, { connects: sends(6) }))).toEqual([
      'ランダムキューブの送信設定は最大 5 個までです。（現在: 6 個）',
    ]);
  });

  it('ボタン・スイッチは送信 2 行まで。オン時・オフ時はそれぞれ 1 行まで', () => {
    expect(
      validatePart(part(CubeType.footSwitch, { connects: rows([ConnectType.sendOn, 1], [ConnectType.sendOff, 2]) })),
    ).toEqual([]);
    expect(
      validatePart(part(CubeType.footSwitch, { connects: rows([ConnectType.sendOn, 1], [ConnectType.sendOn, 2]) })),
    ).toEqual(['「送信: オンになる時」は最大 1 個まで設定可能です。']);
    expect(
      rulesOf(
        part(CubeType.footSwitch, {
          connects: rows([ConnectType.sendOn, 1], [ConnectType.sendOff, 2], [ConnectType.sendOff, 3]),
        }),
      ),
    ).toEqual(['send_limit', 'send_off_duplicate']);
  });

  it('その他のキューブの送信上限のメッセージは表示名を使う（内部 ID を出さない）', () => {
    expect(
      validatePart(part(CubeType.delay, { connects: rows([ConnectType.sendActionInteract, 1], [ConnectType.sendActionInteract, 2]) })),
    ).toEqual(['「ディレイキューブ」の送信設定は最大 1 個までです。（現在: 2 個）']);
  });

  it('受信の種別は 1 パーツに 1 行まで。送信は対象外', () => {
    const p = part(CubeType.commonOther, {
      connects: rows([ConnectType.show, 1], [ConnectType.hide, 2], [ConnectType.show, 3]),
    });
    expect(validatePart(p)).toEqual(['「動作: 表示する (表示ON)」は 1 パーツにつき最大 1 個までしか設定できません。（現在: 2 個）']);
  });

  // 現行は「名前 → チャンネル → …」の順。新しいスキーマでは形と入力範囲（チャンネル）の違反が先に並ぶ
  it('エラーの並び: 入力範囲 → 名前 → 送信数 → 混合キューブ → 受信の重複', () => {
    const p = part(CubeType.logicAnd, {
      name: '',
      connects: rows(
        [ConnectType.sendLogicSatisfied, 0],
        [ConnectType.sendLogicSatisfied, 2],
        [ConnectType.receiveCond1, 3],
        [ConnectType.receiveCond1, 4],
      ),
    });
    expect(validatePart(p)).toEqual([
      'チャンネル番号は 001〜999 の範囲で指定してください。',
      'パーツ名を入力してください。',
      '「混合キューブ」の送信設定は最大 1 個までです。（現在: 2 個）',
      '混合キューブの「動作: 受信 (条件1)」は最大 1 個まで設定可能です。',
      '「動作: 受信 (条件1)」は 1 パーツにつき最大 1 個までしか設定できません。（現在: 2 個）',
    ]);
  });

  it.each([
    [CubeType.delay, ConnectType.receiveDelay],
    [CubeType.random, ConnectType.receiveRandom],
  ] as const)('%s のトリガー受信は1行に限る', (cubeType, type) => {
    expect(rulesOf(part(cubeType, { connects: rows([type, 1], [type, 2]) }))).toEqual(['receive_duplicate']);
  });

  it('受信数の上限（maxReceive）はまだ適用しない（要判断 J9）', () => {
    const p = part(CubeType.counter, {
      connects: rows([ConnectType.show, 1], [ConnectType.incrementCount, 2], [ConnectType.resetCount, 3]),
    });
    expect(validatePart(p)).toEqual([]);
  });

  it('形が壊れているときは規則を確かめない', () => {
    const broken = { ...part(CubeType.delay, { name: '' }), x: 'left' };
    expect(rulesOf(broken)).toEqual([undefined]);
  });

  it('規則の違反と形の違反を区別できる（受信したパーツに「要修正」の印を付けるため）', () => {
    const result = checkPart(part(CubeType.delay, { name: '', delaySeconds: 0 }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((i) => [i.path, i.rule])).toEqual([
      [['delaySeconds'], undefined],
      [['name'], 'name_required'],
    ]);
  });

  it('形だけのスキーマは規則を含まない', () => {
    expect(partShapeSchema.safeParse(part(CubeType.commonOther, { name: '' })).success).toBe(true);
    expect(partSchema.safeParse(part(CubeType.commonOther, { name: '' })).success).toBe(false);
  });
});

describe('コネクト行・タグ・スペース', () => {
  it('コネクト行は順序の値で並べ、同じ値なら行 ID の順（どのクライアントでも同じ並び）', () => {
    const sorted = sortConnectRows({
      b: { type: ConnectType.show, channel: 2, label: '', order: 'a1' },
      c: { type: ConnectType.show, channel: 3, label: '', order: 'a0' },
      a: { type: ConnectType.hide, channel: 4, label: '', order: 'a1' },
    });
    expect(sorted.map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });

  it('規則の数え方は行の並び（順序の値）に従い、マップのキーの順には依存しない', () => {
    const p = part(CubeType.commonOther, {
      connects: {
        z: { type: ConnectType.show, channel: 1, label: '', order: 'a0' },
        y: { type: ConnectType.hide, channel: 2, label: '', order: 'a1' },
        x: { type: ConnectType.hide, channel: 3, label: '', order: 'a2' },
        w: { type: ConnectType.show, channel: 4, label: '', order: 'a3' },
      },
    });
    expect(validatePart(p).map((m) => m.split('」')[0])).toEqual(['「動作: 表示する (表示ON)', '「動作: 非表示にする (表示OFF)']);
  });

  it('並び順のキーが空なら拒む', () => {
    expect(partSchema.safeParse(part(CubeType.commonOther, { order: '' })).success).toBe(false);
    expect(
      partSchema.safeParse(
        part(CubeType.commonOther, {
          connects: { r1: { type: ConnectType.sendActionInteract, channel: 1, label: '', order: '' } },
        }),
      ).success,
    ).toBe(false);
  });

  it('タグはマップで持つ。空や前後の空白は拒む', () => {
    expect(partSchema.safeParse(part(CubeType.commonOther, { tags: { 入口: true, ギミック: true } })).success).toBe(true);
    expect(partSchema.safeParse(part(CubeType.commonOther, { tags: { '': true } })).success).toBe(false);
    expect(partSchema.safeParse(part(CubeType.commonOther, { tags: { ' 入口': true } })).success).toBe(false);
  });

  it('スペースは ID で識別し、同名を許す。名前は空にできない', () => {
    expect(spaceSchema.safeParse({ id: 's1', name: 'スペース1' }).success).toBe(true);
    expect(spaceSchema.safeParse({ id: 's2', name: 'スペース1' }).success).toBe(true);
    expect(spaceSchema.safeParse({ id: 's3', name: ' ' }).success).toBe(false);
    expect(spaceSchema.safeParse({ id: '', name: 'スペース1' }).success).toBe(false);
  });
});
