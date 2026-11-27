// 配線の導出・形状・吸着のテスト。期待値は sim_canvas.dart の規則による。
import { describe, expect, it } from 'vitest';
import { nodeHeight, anchorY, LEFT_ANCHOR_X, RIGHT_ANCHOR_X } from '../src/board/metrics.ts';
import { deriveWires, snapCoordinate, wireGeometry, wirePath, wirelessChannels } from '../src/board/wiring.ts';
import { ConnectType, CubeType } from '../src/engine/definitions.ts';
import { conn, part, relay } from './helpers.ts';

const sender = (id: string, ch: number) => part(id, [conn(`${id}s`, ConnectType.send, ch)]);
const receiver = (id: string, ch: number, type: string = ConnectType.receive, label = '') =>
  part(id, [conn(`${id}r`, type, ch, label)]);

describe('配線の導出', () => {
  it('同じチャンネルの送信 N 行と受信 M 行で N×M 本になる', () => {
    const parts = [sender('a', 1), sender('b', 1), receiver('c', 1), receiver('d', 1), receiver('e', 1)];
    expect(deriveWires(parts)).toHaveLength(6);
  });

  it('受信行が4つ以上のチャンネルは、フォーカス中だけ線を出す', () => {
    const parts = [sender('a', 1), ...['b', 'c', 'd', 'e'].map((id) => receiver(id, 1))];
    expect([...wirelessChannels(parts)]).toEqual([1]);
    expect(deriveWires(parts)).toHaveLength(0);
    expect(deriveWires(parts, 1)).toHaveLength(4);
  });

  it('リセット系の受信（種別またはラベル）があるチャンネルはワイヤレス', () => {
    const parts = [receiver('a', 2, ConnectType.resetCount), receiver('b', 3, ConnectType.receive, '扉リセット')];
    expect([...wirelessChannels(parts)].sort()).toEqual([2, 3]);
  });

  it('自己ループは、共通/その他以外のキューブでも描く', () => {
    const self = part('x', [conn('r', ConnectType.receive, 5), conn('s', ConnectType.sendOn, 5)], {
      cubeType: CubeType.buttonOrSwitch,
    });
    expect(deriveWires([self])).toMatchObject([{ sourceId: 'x', targetId: 'x', sendIndex: 1, recvIndex: 0 }]);
  });
});

describe('配線の形状', () => {
  const a = relay('a', 9, 1);
  const b = relay('b', 1, 2);
  const at = (x: number, y: number) => ({ x, y });
  const geometry = (bx: number, by: number) => wireGeometry(a, at(0, 0), 1, b, at(bx, by), 0);

  it.each([
    [232, 0, 'across', 'right', 'left'],
    [-232, 0, 'across', 'left', 'right'],
    [231, 400, 'sameSide', 'right', 'right'],
    [0, -400, 'sameSide', 'left', 'left'],
  ])('受信側が (%i, %i) のとき %s %s→%s', (x, y, kind, sourceSide, targetSide) => {
    expect(geometry(x, y)).toMatchObject({ kind, sourceSide, targetSide });
  });

  it('端点は固定寸法から決まる', () => {
    expect(geometry(500, 100)).toMatchObject({
      from: { x: RIGHT_ANCHOR_X, y: anchorY(1) },
      to: { x: 500 + LEFT_ANCHOR_X, y: 100 + anchorY(0) },
    });
    expect([LEFT_ANCHOR_X, RIGHT_ANCHOR_X, anchorY(0), anchorY(1)]).toEqual([24, 266, 123.5, 171.5]);
    expect(nodeHeight(a)).toBe(204.5);
  });

  it('直角配線は折れ線になり、自己ループは直角にしない', () => {
    expect(wirePath(geometry(500, 100), true).match(/L/g)).toHaveLength(3);
    expect(wirePath(wireGeometry(a, at(0, 0), 1, a, at(0, 0), 0), true)).toContain(' C ');
  });
});

describe('40px の吸着（Dart の round と同じ丸め）', () => {
  it.each([
    [19.9, 0],
    [20, 40],
    [60, 80],
    [-19.9, 0],
    [-20, -40],
    [-60, -80],
    [1234.5, 1240],
  ])('%f → %i', (input, expected) => {
    expect(snapCoordinate(input)).toBe(expected);
  });
});
