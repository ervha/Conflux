// @vitest-environment node

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';
import { openJsonStore } from '../../mcp/jsonStore';
import { encodeConfluxFile } from '@/data/io';
import { createPart } from '@/domain';
import { createCore, type Access } from '@/mcp/core';
import { REMOVED_CONNECT_TYPES } from '../removedConnectTypes';

const access: Access = {
  uid: 'local',
  scopes: new Set(['read', 'write']),
  usage: { available: true, dailyLimit: null },
};

const resultSchema = z.object({ structuredContent: z.object({ result: z.unknown().optional(), error: z.unknown().optional() }) });
let directory: string;
let path: string;
let call: ReturnType<typeof createCore>;
let spaceId: string;

async function tool(name: string, args: Record<string, unknown>, policy = access) {
  const result = await call('tools/call', { name, arguments: args }, policy);
  return resultSchema.parse(result).structuredContent;
}

async function addPart() {
  const { result } = await tool('add_part', { spaceId, cubeType: 'foot_switch', name: 'スイッチ' });
  return z.object({ partId: z.string() }).parse(result).partId;
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'conflux-mcp-'));
  path = join(directory, 'local.json');
  const store = await openJsonStore(path);
  call = createCore(store);
  const [space] = await store.list('local');
  if (!space) throw new Error('初期スペースがありません。');
  spaceId = space.id;
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it('rejects an invalid order key in a .conflux seed without creating the store', async () => {
  const part = createPart({ id: spaceId, spaceId, cubeType: 'foot_switch', name: 'スイッチ', order: 'a0' });
  const seed = join(directory, 'seed.conflux');
  const destination = join(directory, 'seeded.json');
  await writeFile(seed, await encodeConfluxFile({ name: 'テスト', memos: {}, parts: new Map([[part.id, part]]) }));

  await expect(openJsonStore(destination, seed)).rejects.toThrow('パーツ #1 (スイッチ): 並び順のキー "a0" が正しくありません。');
  await expect(readFile(destination)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('returns a tool error when adding to a store seeded with an invalid key by an older server', async () => {
  const partId = await addPart();
  const store = await openJsonStore(path);
  const { content } = await store.read(access.uid, spaceId);
  const part = content.parts.get(partId);
  if (!part) throw new Error('パーツが見つかりません。');

  const legacy = JSON.stringify({
    version: 1,
    spaces: [{
      id: spaceId,
      name: content.name,
      memos: content.memos,
      parts: [{ part: { ...part, order: 'a0' }, rev: 1, deletedAt: null }],
    }],
  });
  await writeFile(path, legacy);

  expect(await call('tools/call', {
    name: 'add_part', arguments: { spaceId, cubeType: 'foot_switch', name: '追加' },
  }, access)).toMatchObject({
    isError: true,
    structuredContent: { error: { code: 'invalid_order_key', message: expect.stringContaining('a0') } },
  });
  expect(await readFile(path, 'utf8')).toBe(legacy);
});

it('compares revisions and preserves the winning update across independent adapters', async () => {
  const partId = await addPart();
  const otherClient = createCore(await openJsonStore(path));
  const args = { spaceId, partId, expectedRev: 1 };
  expect((await tool('update_part', { ...args, fields: { name: '新しい名前' } })).result)
    .toMatchObject({ rev: 2 });
  const before = await readFile(path, 'utf8');
  expect(await otherClient('tools/call', {
    name: 'update_part', arguments: { ...args, fields: { name: '古い名前' } },
  }, access)).toMatchObject({
    isError: true,
    structuredContent: { error: { code: 'revision_conflict', rev: 2, part: { name: '新しい名前' } } },
  });
  expect(await readFile(path, 'utf8')).toBe(before);
});

it('moves parts to trash and restores them with a new revision', async () => {
  const partId = await addPart();
  expect((await tool('delete_part', { spaceId, partId, expectedRev: 1 })).result).toMatchObject({ rev: 2 });
  expect((await tool('get_part', { spaceId, partId })).error).toMatchObject({ code: 'part_not_found' });
  expect((await tool('restore_part', { spaceId, partId })).result).toMatchObject({ rev: 3, part: { id: partId } });
});

it('enforces the scope on both discovery and invocation', async () => {
  const writeLess: Access = { ...access, scopes: new Set(['read']) };
  const listed = z.object({ tools: z.array(z.object({ name: z.string() })) })
    .parse(await call('tools/list', undefined, writeLess));
  expect(listed.tools.map(({ name }) => name)).toContain('get_part');
  expect(listed.tools.map(({ name }) => name)).not.toContain('set_channel_memo');
  expect((await tool('set_channel_memo', { spaceId, channel: 1, text: 'メモ' }, writeLess)).error)
    .toMatchObject({ code: 'access_denied' });
});

it('simulates the saved circuit without changing it', async () => {
  const partId = await addPart();
  const args = { spaceId, operations: [{ type: 'userTriggerPart', partId }], seed: 17 };
  const before = await readFile(path, 'utf8');
  const { result } = await tool('simulate_circuit', args);
  expect(result).toMatchObject({ isTruncated: false, nodes: { [partId]: { isPoweredOn: true } } });
  expect((await tool('simulate_circuit', args)).result).toEqual(result);
  expect(await readFile(path, 'utf8')).toBe(before);
});

it.each(['foot_switch', 'foot_switch_b', 'access_switch', 'arks_decoy', 'message_pack'])(
  'publishes %s with unverified game status',
  async (id) => {
    const resource = z.object({ contents: z.array(z.object({ text: z.string() })) }).parse(
      await call('resources/read', { uri: `conflux://spec/cubes/${id}` }, access),
    );
    const [content] = resource.contents;
    if (!content) throw new Error('仕様リソースが空です。');
    expect(JSON.parse(content.text)).toMatchObject({ id, status: '未確認' });
  },
);

it('publishes supported connect types and leaves game constraints unverified', async () => {
  const resource = z.object({ contents: z.array(z.object({ text: z.string() })) }).parse(
    await call('resources/read', { uri: 'conflux://spec/connect-types' }, access),
  );
  const [content] = resource.contents;
  if (!content) throw new Error('仕様リソースが空です。');
  const entries = z.array(z.object({ id: z.string() })).parse(JSON.parse(content.text));
  expect(entries).toHaveLength(34);
  expect(entries).toEqual(expect.arrayContaining([{ id: 'receive_delay' }, { id: 'receive_random' }]));
  for (const id of REMOVED_CONNECT_TYPES) expect(entries).not.toContainEqual({ id });
  expect((await tool('check_game_constraints', {})).result).toMatchObject({ verified: [], unknown: expect.any(Array) });
});

it('leaves the file untouched when a channel move has unresolved memo conflicts', async () => {
  await tool('set_channel_memo', { spaceId, channel: 1, text: '移動元' });
  await tool('set_channel_memo', { spaceId, channel: 2, text: '移動先' });
  const args = { spaceId, move: { kind: 'replace', from: 1, to: 2 } };
  const before = await readFile(path, 'utf8');
  expect((await tool('plan_channel_move', args)).result).toMatchObject({
    memoConflicts: [{ channel: 2 }],
  });
  expect((await tool('apply_channel_move', args)).error).toMatchObject({ code: 'memo_conflict' });
  expect(await readFile(path, 'utf8')).toBe(before);
  await tool('apply_channel_move', { ...args, memoChoices: [{ channel: 2, text: '移動元' }] });
  expect((await tool('get_space', { spaceId, includeParts: false, includeMemos: true })).result)
    .toMatchObject({ memos: { '2': '移動元' } });
});

it('updates coordinates without changing part order during auto-layout', async () => {
  const partId = await addPart();
  const args = { spaceId, partId };
  const before = z.object({ part: z.object({ order: z.string(), x: z.number(), y: z.number() }) })
    .parse((await tool('get_part', args)).result);
  expect((await tool('auto_layout', { spaceId })).result).toMatchObject({ updatedParts: 1 });
  const after = z.object({ part: z.object({ order: z.string(), x: z.number(), y: z.number() }) })
    .parse((await tool('get_part', args)).result);
  expect(after.part.order).toBe(before.part.order);
  expect(after.part.x).not.toBe(before.part.x);
});
