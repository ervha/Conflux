// @vitest-environment node
import { gzipSync, gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { checkPart, ConnectType, createPart, CubeType } from '@/domain';
import { decodeSnapshot, encodeSnapshot } from '@/versions/snapshot';

describe('conflux-snapshot', () => {
  it('盤面の要修正パーツと行の ID を保持し、読み込み先のスペースに結びつける', async () => {
    const part = {
      ...createPart({ id: 'part-1', spaceId: 'source', cubeType: CubeType.footSwitch, order: 'a0' }),
      connects: { 'row-1': { type: ConnectType.sendOn, channel: 1, label: '', order: 'a0' } },
    };
    expect(checkPart(part).ok).toBe(false);
    const content = { name: '盤面', parts: new Map([[part.id, part]]), memos: { '1': '起動' } };
    const { bytes, partCount, memoCount } = await encodeSnapshot(content);
    const raw: unknown = JSON.parse(gunzipSync(bytes).toString());
    expect(raw).toMatchObject({ format: 'conflux-snapshot', version: 1, space: { parts: [{ id: part.id }] } });
    expect(raw).not.toMatchObject({ space: { parts: [{ spaceId: 'source' }] } });
    expect({ partCount, memoCount }).toEqual({ partCount: 1, memoCount: 1 });
    expect(await decodeSnapshot('target', bytes)).toEqual({
      ...content, parts: new Map([[part.id, { ...part, spaceId: 'target' }]]),
    });
  });

  it('未知の形式・壊れたパーツ・展開上限を超えるデータを拒否する', async () => {
    const encode = (version: number, parts: unknown[]) => gzipSync(JSON.stringify({
      format: 'conflux-snapshot', version, space: { name: '盤面', memos: {}, parts },
    }));
    await expect(decodeSnapshot('target', encode(2, []))).rejects.toThrow();
    await expect(decodeSnapshot('target', encode(1, [{ id: 'bad' }]))).rejects.toThrow();
    await expect(decodeSnapshot('target', gzipSync('x'.repeat(5 * 1024 * 1024 + 1))))
      .rejects.toThrow(/5 MiB/);
  });
});
