import { describe, expect, it } from 'vitest';
import { diagnose } from '@/analysis';
import { boardOverview } from '@/board/boardOverview';
import { buildPresetSeed } from '@/preview/presets';
import { checkPart, ConnectType, createPart, CubeType, getReceiveOptions, getSendOptions } from '@/domain';
import { p } from './helpers';

const overload = (parts: Parameters<typeof diagnose>[0]) => diagnose(parts).filter((d) => d.rule === 'connect_overload_risk');
const source = p('source', [['send_on', 1]], { cubeType: 'foot_switch' });
const receivers = (n: number) => Array.from({ length: n }, (_, i) => p(`r${i}`, [['show', 1]]));

describe('通信過剰', () => {
  it('単一送信の受信は20件まで許容し、自分自身は数えない', () => {
    const self = p('source', [['send_on', 1], ['show', 1]], { cubeType: 'foot_switch' });
    expect(overload([self, ...receivers(20)])).toEqual([]);
    expect(overload([self, ...receivers(21)])).toMatchObject([{ severity: 'warning', channel: 1 }]);
  });
  it('直列では警告せず、多段分岐と大量配信では警告する', () => {
    expect(overload(buildPresetSeed('sparse-300').parts)).toEqual([]);
    expect(overload(buildPresetSeed('showcase').parts)).toEqual([]);
    expect(overload(buildPresetSeed('dense-300').parts).length).toBeGreaterThan(0);
    expect(overload(buildPresetSeed('fanout-300').parts).length).toBeGreaterThan(0);
  });
  it('ランダム送信の候補を加算せず、それぞれの経路を調べる', () => {
    const random = p('random', [['receive_random', 1], ['send_random', 2], ['send_random', 3]], { cubeType: 'random' });
    const left = Array.from({ length: 15 }, (_, i) => p(`l${i}`, [['show', 2]]));
    const right = Array.from({ length: 15 }, (_, i) => p(`z${i}`, [['show', 3]]));
    expect(overload([source, random, ...left, ...right])).toEqual([]);
  });
  it('ランダム分岐は直後の受信数だけでなく後段の集中も評価する', () => {
    const random = p('random', [['receive_random', 1], ['send_random', 2], ['send_random', 3]], { cubeType: 'random' });
    const first = Array.from({ length: 3 }, (_, i) => p(`a${i}`, [['play_text_effect', 3], ['send_effect_end', 4]], { cubeType: 'text_effect' }));
    const second = Array.from({ length: 3 }, (_, i) => p(`b${i}`, [['play_text_effect', 4], ['send_effect_end', 5]], { cubeType: 'text_effect' }));
    const last = Array.from({ length: 3 }, (_, i) => p(`c${i}`, [['show', 5]]));
    expect(overload([source, random, p('small', [['show', 2]]), ...first, ...second, ...last]).some((d) => d.partIds.includes('source'))).toBe(true);
  });
  it('混合キューブは1波で2条件を受けても1回まで発火する', () => {
    const logic = p('logic', [['receive_cond1', 1], ['receive_cond2', 1], ['send_logic_satisfied', 2]], { cubeType: 'logic_and' });
    const targets = Array.from({ length: 11 }, (_, i) => p(`t${i}`, [['show', 2]]));
    expect(overload([source, logic, ...targets])).toEqual([]);
  });
  it('循環を再訪時に打ち切る', () => {
    const a = p('a', [['receive_random', 1], ['send_random', 2]], { cubeType: 'random' });
    const b = p('b', [['receive_random', 2], ['send_random', 1]], { cubeType: 'random' });
    expect(overload([source, a, b])).toEqual([]);
  });
});

describe('設置数と接続の境界', () => {
  it.each([[CubeType.arksDecoy, 20], [CubeType.messagePack, 15]] as const)('%s は上限を超えると警告する', (cubeType, limit) => {
    const parts = Array.from({ length: limit + 1 }, (_, i) => createPart({ id: `${i}`, spaceId: 's', order: `${i}`, cubeType }));
    expect(diagnose(parts.slice(0, limit)).filter((d) => d.rule === 'placement_limit')).toEqual([]);
    expect(diagnose(parts).filter((d) => d.rule === 'placement_limit')).toMatchObject([{ severity: 'warning' }]);
  });
  it('自己完結は未接続1件、別パーツへの配送があれば接続済み', () => {
    const self = p('self', [['send_on', 1], ['show', 1]], { cubeType: 'foot_switch' });
    expect(diagnose([self]).filter((d) => d.rule.startsWith('channel_'))).toMatchObject([{ rule: 'channel_sender_only', channel: 1 }]);
    expect(boardOverview([self]).unconnectedCount).toBe(1);
    expect(boardOverview([self, p('other', [['show', 1]])]).connectedCount).toBe(1);
  });
  it('各パーツに未対応の送受信を拒否し、対応する受信は重複のみ拒否する', () => {
    const invalid = p('d', [['send_action_interact', 1], ['increment_count', 2]], { cubeType: 'delay' });
    const result = checkPart(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.filter((issue) => issue.rule === 'unsupported_connect_type')).toHaveLength(2);
    expect(getSendOptions(CubeType.delay)).not.toContain(ConnectType.sendActionInteract);
    expect(getReceiveOptions(CubeType.delay)).not.toContain(ConnectType.incrementCount);
  });
});
