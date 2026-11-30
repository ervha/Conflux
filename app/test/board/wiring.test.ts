import { describe, expect, it } from 'vitest';
import { ConnectType, CubeType, createPart, type Part } from '@/domain';
import {
  GRID_SIZE,
  channelUsage,
  deriveWires,
  nodeHeight,
  parseRowHandleId,
  rowHandleId,
  snapCoordinate,
  wireGeometry,
  wirePath,
  wirelessChannels,
} from '@/layout';
import { NODE } from '@/theme/dimensions';

function makePart(
  id: string,
  opts: {
    cubeType?: Part['cubeType'];
    x?: number;
    y?: number;
    connects?: { id: string; type: Part['connects'][string]['type']; channel: number; label?: string }[];
  } = {},
): Part {
  const base = createPart({
    id,
    spaceId: 's1',
    name: id,
    cubeType: opts.cubeType ?? CubeType.commonOther,
    order: 'a',
    x: opts.x ?? 0,
    y: opts.y ?? 0,
  });
  const connects: Part['connects'][string] extends infer R ? Record<string, R> : never = {};
  (opts.connects ?? []).forEach((c, idx) => {
    connects[c.id] = {
      type: c.type,
      channel: c.channel,
      label: c.label ?? '',
      order: String.fromCharCode(65 + idx),
    };
  });
  return { ...base, connects };
}

describe('wiring', () => {
  it('N x M 展開・安定 ID・自己ループを除外を満たす', () => {
    const s1 = makePart('s1', {
      connects: [{ id: 'sr1', type: ConnectType.sendActionInteract, channel: 1 }],
    });
    const r1 = makePart('r1', {
      connects: [{ id: 'rr1', type: ConnectType.show, channel: 1 }],
    });
    const r2 = makePart('r2', {
      connects: [{ id: 'rr2', type: ConnectType.show, channel: 1 }],
    });
    const selfAllowed = makePart('self-common', {
      cubeType: CubeType.commonOther,
      connects: [
        { id: 'rs', type: ConnectType.sendActionInteract, channel: 2 },
        { id: 'rr', type: ConnectType.show, channel: 2 },
      ],
    });
    const selfForbidden = makePart('self-btn', {
      cubeType: CubeType.footSwitch,
      connects: [
        { id: 'bs', type: ConnectType.sendOn, channel: 3 },
        { id: 'br', type: ConnectType.show, channel: 3 },
      ],
    });

    const wires = deriveWires([s1, r1, r2, selfAllowed, selfForbidden]);
    expect(wires.map((w) => w.id)).toEqual([
      's1:sr1>r1:rr1',
      's1:sr1>r2:rr2',
    ]);
  });

  it('4 受信以上およびリセット種別・ラベルのチャンネルをワイヤレス扱いとし、フォーカス時のみ線を生やす', () => {
    const fanoutSender = makePart('sender', {
      connects: [
        { id: 's1', type: ConnectType.sendActionInteract, channel: 10 },
        { id: 's2', type: ConnectType.sendActionInteract, channel: 20 },
        { id: 's3', type: ConnectType.sendActionInteract, channel: 30 },
      ],
    });
    const fanoutReceivers = [0, 1, 2, 3].map((i) =>
      makePart(`recv-${i}`, { connects: [{ id: `r-${i}`, type: ConnectType.show, channel: 10 }] }),
    );
    const resetReceiver = makePart('reset-type', {
      connects: [{ id: 'rt', type: ConnectType.timerReset, channel: 20 }],
    });
    const resetLabelReceiver = makePart('reset-label', {
      connects: [{ id: 'rl', type: ConnectType.show, channel: 30, label: 'リセット用' }],
    });

    const parts = [fanoutSender, ...fanoutReceivers, resetReceiver, resetLabelReceiver];
    const wireless = wirelessChannels(parts);
    expect([...wireless].sort((a, b) => a - b)).toEqual([10, 20, 30]);

    expect(deriveWires(parts, null)).toEqual([]);
    expect(deriveWires(parts, 10)).toHaveLength(4);
    expect(deriveWires(parts, 20)).toHaveLength(1);
    expect(deriveWires(parts, 30)).toHaveLength(1);
  });

  it('相対位置に応じて端子左右と線種（across / sameSide / selfLoop）およびパスを切り替える', () => {
    const a = makePart('a', { x: 0, y: 0, connects: [{ id: 'sa', type: ConnectType.sendActionInteract, channel: 1 }] });
    const bRight = makePart('b', {
      x: NODE.width,
      y: 0,
      connects: [{ id: 'rb', type: ConnectType.show, channel: 1 }],
    });
    const bLeft = makePart('c', {
      x: -NODE.width,
      y: 0,
      connects: [{ id: 'rc', type: ConnectType.show, channel: 1 }],
    });
    const bBelow = makePart('d', {
      x: 40,
      y: nodeHeight(a) + 60,
      connects: [{ id: 'rd', type: ConnectType.show, channel: 1 }],
    });
    const bAbove = makePart('e', {
      x: 40,
      y: -(nodeHeight(a) + 60),
      connects: [{ id: 're', type: ConnectType.show, channel: 1 }],
    });

    const gRight = wireGeometry(a, { x: a.x, y: a.y }, 0, bRight, { x: bRight.x, y: bRight.y }, 0);
    expect(gRight).toMatchObject({ kind: 'across', sourceSide: 'right', targetSide: 'left' });

    const gLeft = wireGeometry(a, { x: a.x, y: a.y }, 0, bLeft, { x: bLeft.x, y: bLeft.y }, 0);
    expect(gLeft).toMatchObject({ kind: 'across', sourceSide: 'left', targetSide: 'right' });

    const gBelow = wireGeometry(a, { x: a.x, y: a.y }, 0, bBelow, { x: bBelow.x, y: bBelow.y }, 0);
    expect(gBelow).toMatchObject({ kind: 'sameSide', sourceSide: 'right', targetSide: 'right' });

    const gAbove = wireGeometry(a, { x: a.x, y: a.y }, 0, bAbove, { x: bAbove.x, y: bAbove.y }, 0);
    expect(gAbove).toMatchObject({ kind: 'sameSide', sourceSide: 'left', targetSide: 'left' });

    const gSelf = wireGeometry(a, { x: a.x, y: a.y }, 0, a, { x: a.x, y: a.y }, 0);
    expect(gSelf).toMatchObject({ kind: 'selfLoop', sourceSide: 'right', targetSide: 'right' });

    expect(wirePath(gRight, false)).toContain(' C ');
    expect(wirePath(gRight, true)).toContain(' L ');
    expect(wirePath(gSelf, true)).toContain(' C ');
  });

  it('snapCoordinate は負の .5 も 0 から遠い側へ丸める（Dart 互換）', () => {
    expect(GRID_SIZE).toBe(40);
    expect(snapCoordinate(20)).toBe(40);
    expect(snapCoordinate(-20)).toBe(-40);
    expect(snapCoordinate(-0.1)).toBe(0);
    expect(Object.is(snapCoordinate(-0.1), -0)).toBe(false);
    expect(snapCoordinate(59)).toBe(40);
    expect(snapCoordinate(60)).toBe(80);
  });

  it('channelUsage と J8 用ハンドル ID 変換が正しく動く', () => {
    const p1 = makePart('p1', {
      connects: [
        { id: 'r1', type: ConnectType.sendActionInteract, channel: 5 },
        { id: 'r2', type: ConnectType.show, channel: 8 },
      ],
    });
    const usage = channelUsage([p1]);
    expect([...usage.sent]).toEqual([5]);
    expect([...usage.received]).toEqual([8]);

    expect(parseRowHandleId(rowHandleId('left', 'row-1'))).toEqual({ side: 'left', rowId: 'row-1' });
    expect(parseRowHandleId(rowHandleId('right', 'a:b'))).toEqual({ side: 'right', rowId: 'a:b' });
    expect(parseRowHandleId('wire')).toBeNull();
    expect(parseRowHandleId(null)).toBeNull();
  });
});
