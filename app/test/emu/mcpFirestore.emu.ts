import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { createFirestoreSpaceStore } from '../../mcp-server/src/firestoreSpaceStore';
import { createInvite, createSpace, joinWithInvite, openFirestoreSpace, SpaceSession } from '@/data';
import { createCore, type Access } from '@/mcp/core';
import { PROJECT_ID, clearEmulatorData, createEmuClient, makeEmuPart } from './emulator';

const response = z.object({ structuredContent: z.object({ result: z.unknown().optional(), error: z.unknown().optional() }) });
const idResult = z.object({ partId: z.string() });
const options = { inviteOrigin: 'https://conflux.example.test' };

function mcp(db: ReturnType<typeof getFirestore>, client: Awaited<ReturnType<typeof createEmuClient>>) {
  const auth = client.authState();
  if (auth.kind === 'guest') throw new Error('Expected a signed-in user');
  const store = createFirestoreSpaceStore(db, auth, options);
  const core = createCore(store);
  const access: Access = {
    uid: client.uid, auth, scopes: new Set(['read', 'write']), usage: { available: true, dailyLimit: null },
  };
  return {
    store,
    async call(name: string, args: Record<string, unknown>, request = access) {
      const output = await core('tools/call', { name, arguments: args }, request);
      return response.parse(output).structuredContent;
    },
    access,
  };
}

let admin: ReturnType<typeof initializeApp>;
let db: ReturnType<typeof getFirestore>;
let owner: Awaited<ReturnType<typeof createEmuClient>>;
let editor: Awaited<ReturnType<typeof createEmuClient>>;
let viewer: Awaited<ReturnType<typeof createEmuClient>>;

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator required');
  await clearEmulatorData();
  admin = initializeApp({ projectId: PROJECT_ID }, 'mcp-firestore-test');
  db = getFirestore(admin);
  owner = await createEmuClient('mcp-owner', { user: 'mcp-owner' });
  editor = await createEmuClient('mcp-editor');
  viewer = await createEmuClient('mcp-viewer');
});

afterAll(async () => {
  await Promise.all([owner?.dispose(), editor?.dispose(), viewer?.dispose()]);
  if (db) await db.terminate();
  if (admin) await deleteApp(admin);
});

async function share(spaceId: string, client: typeof owner, role: 'editor' | 'viewer') {
  const { token } = await createInvite(owner.db, owner.uid, spaceId, role);
  await joinWithInvite(client.db, client.uid, spaceId, token, role);
}

it('keeps independent fields and uses Web LWW for the same field without accepting a stale MCP revision', async () => {
  const seed = makeEmuPart(0);
  const spaceId = await createSpace(owner.db, owner.authState(), '共同編集', { parts: [seed] });
  await share(spaceId, editor, 'editor');
  const session = await SpaceSession.open(openFirestoreSpace(editor.db, editor.uid, spaceId), { queuePolicy: { delayMs: 0 } });
  const { call } = mcp(db, owner);
  const { id: partId } = seed;
  const args = { spaceId, partId };

  try {
    await disableNetwork(editor.db);
    const pending = session.dispatch({ type: 'editPart', id: partId, edits: [
      { path: ['name'], value: 'Web の名前' },
      { path: ['x'], value: 450 },
    ] }).done;

    expect((await call('update_part', { ...args, expectedRev: 1, fields: { name: 'MCP の名前', y: 300 } })).result)
      .toMatchObject({ rev: 2 });
    await enableNetwork(editor.db);
    await pending;

    expect((await call('get_part', args)).result)
      .toMatchObject({ rev: 3, part: { name: 'Web の名前', x: 450, y: 300 } });
    expect((await call('update_part', { ...args, expectedRev: 2, fields: { name: '古い編集' } })).error)
      .toMatchObject({ code: 'revision_conflict', rev: 3, part: { name: 'Web の名前' } });

    expect((await call('update_part', { ...args, expectedRev: 3, fields: { name: 'MCP の確定編集' } })).result)
      .toMatchObject({ rev: 4 });
    await expect.poll(() => session.view().parts.get(partId)).toMatchObject({ name: 'MCP の確定編集', x: 450, y: 300 });
  } finally {
    await enableNetwork(editor.db);
    session.close();
  }
});

it('applies the bound identity, role and scope to granular reads and writes', async () => {
  const spaceId = await createSpace(owner.db, owner.authState(), '権限テスト');
  const owned = mcp(db, owner);
  const editing = mcp(db, editor);
  const viewing = mcp(db, viewer);
  const get = { spaceId, includeParts: false, includeMemos: false };
  expect((await viewing.call('get_space', get)).error).toMatchObject({ code: 'access_denied' });
  await share(spaceId, editor, 'editor');
  await share(spaceId, viewer, 'viewer');

  const add = { spaceId, cubeType: 'foot_switch', name: '追加パーツ' };
  expect((await viewing.call('add_part', add, { ...viewing.access, uid: owner.uid })).error)
    .toMatchObject({ code: 'access_denied' });
  expect((await editing.call('add_part', add, { ...editing.access, scopes: new Set(['read']) })).error)
    .toMatchObject({ code: 'access_denied' });
  expect((await viewing.call('add_part', add)).error).toMatchObject({ code: 'access_denied' });
  const first = idResult.parse((await editing.call('add_part', add)).result);
  const second = idResult.parse((await editing.call('add_part', add)).result);
  expect((await viewing.call('list_spaces', {})).result).toMatchObject({ spaces: [{ id: spaceId, role: 'viewer' }] });
  expect((await viewing.call('get_space', get)).result).toMatchObject({ role: 'viewer', stats: { totalParts: 2 } });
  expect((await viewing.call('get_space', { ...get, includeParts: true, summaryOnly: true })).result)
    .toMatchObject({ parts: [{ id: first.partId }, { id: second.partId }] });
  expect((await editing.call('rename_space', { spaceId, name: '変更' })).error).toMatchObject({ code: 'access_denied' });
  expect((await editing.call('list_invites', { spaceId })).error).toMatchObject({ code: 'access_denied' });

  expect((await owned.call('delete_part', { spaceId, ...first, expectedRev: 1 })).result).toMatchObject({ rev: 2 });
  expect((await viewing.call('get_space', get)).result).toMatchObject({ stats: { totalParts: 1 } });
  expect((await viewing.call('get_part', { spaceId, ...first })).error).toMatchObject({ code: 'part_not_found' });
  expect((await editing.call('restore_part', { spaceId, ...first })).result).toMatchObject({ rev: 3 });
  expect((await viewing.call('get_part', { spaceId, ...first })).result).toMatchObject({ rev: 3 });
});

it('creates Web-compatible spaces, memos and invitations through the MCP tools', async () => {
  const { call } = mcp(db, owner);
  const { spaceId } = z.object({ spaceId: z.string() }).parse((await call('create_space', { name: 'MCP で作成' })).result);
  expect((await call('set_channel_memo', { spaceId, channel: 1, text: 'MCP のメモ' })).result)
    .toMatchObject({ channel: 1, text: 'MCP のメモ' });
  const session = await SpaceSession.open(openFirestoreSpace(owner.db, owner.uid, spaceId), { queuePolicy: { delayMs: 0 } });
  try {
    expect(session.view()).toMatchObject({ name: 'MCP で作成', memos: { '1': 'MCP のメモ' } });
    await session.dispatch({ type: 'setMemo', ch: 2, text: 'Web のメモ', debounced: false }).done;
    expect((await call('set_channel_memo', { spaceId, channel: 1, text: null })).result).toMatchObject({ text: null });
    await expect.poll(() => session.view().memos).toEqual({ '2': 'Web のメモ' });
  } finally {
    session.close();
  }

  const created = await call('create_invite', { spaceId, role: 'viewer' });
  const { url } = z.object({ url: z.url() }).parse(created.result);
  const token = z.string().parse(new URL(url).searchParams.get('token'));
  const listed = await call('list_invites', { spaceId });
  expect(JSON.stringify(listed)).not.toContain(token);
  await joinWithInvite(viewer.db, viewer.uid, spaceId, token, 'viewer');
  expect((await mcp(db, viewer).call('get_space', { spaceId, includeParts: false, includeMemos: true })).result)
    .toMatchObject({ role: 'viewer', memos: { '2': 'Web のメモ' } });
});
