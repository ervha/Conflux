// @vitest-environment node

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { openJsonStore } from '../../mcp/jsonStore';
import {
  CONFIRMATION_TTL_MS,
  createConfirmationGate,
  createMemoryConfirmationStore,
  type ConfirmationGate,
} from '@/mcp/confirmation';
import { createCore, type Access } from '@/mcp/core';
import type { SpaceStore } from '@/mcp/storage';

const ownerAccess: Access = {
  uid: 'owner-1',
  clientId: 'client-a',
  scopes: new Set(['read', 'write']),
  usage: { available: true, dailyLimit: null },
};

const resultSchema = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.object({
    result: z.unknown().optional(),
    error: z.unknown().optional(),
  }),
});

const promptSchema = z.object({
  status: z.literal('confirmation_required'),
  confirmationId: z.string(),
  confirmUrl: z.string(),
  expiresAt: z.number(),
  summary: z.record(z.string(), z.unknown()),
});

let directory: string;
let storePath: string;
let nowMs: number;
let gate: ConfirmationGate;
let deletedSpaces: string[];
let roleOverride: 'owner' | 'editor' | 'viewer';
let baseStore: SpaceStore;
let hostedStore: SpaceStore;
let call: ReturnType<typeof createCore>;
let spaceId: string;

async function callTool(name: string, args: Record<string, unknown>, access: Access = ownerAccess) {
  const response = await call('tools/call', { name, arguments: args }, access);
  return resultSchema.parse(response).structuredContent;
}

async function addAndTrashPart(name = '確認パーツ') {
  const added = await callTool('add_part', { spaceId, cubeType: 'foot_switch', name });
  const { partId } = z.object({ partId: z.string() }).parse(added.result);
  const trashed = await callTool('delete_part', { spaceId, partId, expectedRev: 1 });
  const { rev } = z.object({ rev: z.number() }).parse(trashed.result);
  return { partId, rev };
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'conflux-mcp-confirm-'));
  storePath = join(directory, 'local.json');
  baseStore = await openJsonStore(storePath);
  const [space] = await baseStore.list('local');
  if (!space) throw new Error('初期スペースがありません。');
  spaceId = space.id;

  nowMs = 1_700_000_000_000;
  deletedSpaces = [];
  roleOverride = 'owner';

  gate = createConfirmationGate({
    store: createMemoryConfirmationStore(() => nowMs),
    confirmBaseUrl: 'https://mcp.conflux.test/confirm/',
    now: () => nowMs,
  });

  hostedStore = {
    ...baseStore,
    async list(uid) {
      return (await baseStore.list(uid)).map((entry) => ({ ...entry, role: roleOverride }));
    },
    async read(uid, id) {
      const snap = await baseStore.read(uid, id);
      return { ...snap, summary: { ...snap.summary, role: roleOverride } };
    },
    mutate(uid, id, plan) {
      return baseStore.mutate(uid, id, (snap, now) =>
        plan({ ...snap, summary: { ...snap.summary, role: roleOverride } }, now));
    },
    spaceDeletion: {
      async delete(_uid, id) {
        if (deletedSpaces.includes(id)) {
          throw new Error('すでに削除済みのスペースです。');
        }
        deletedSpaces.push(id);
      },
    },
  };

  call = createCore(hostedStore, { confirmationGate: gate });
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

it('never exposes destructive tools without a confirmation gate even when spaceDeletion exists', async () => {
  const withoutGate = createCore(hostedStore);
  const listed = z.object({ tools: z.array(z.object({ name: z.string() })) })
    .parse(await withoutGate('tools/list', undefined, ownerAccess));
  expect(listed.tools.map((entry) => entry.name)).not.toContain('delete_space');
  expect(listed.tools.map((entry) => entry.name)).not.toContain('purge_part');

  await expect(withoutGate('tools/call', { name: 'delete_space', arguments: { spaceId } }, ownerAccess))
    .rejects.toMatchObject({ code: -32602 });
  await expect(withoutGate('tools/call', { name: 'purge_part', arguments: { spaceId, partId: 'p1', expectedRev: 1 } }, ownerAccess))
    .rejects.toMatchObject({ code: -32602 });
});

it('exposes destructive tools only for write scope when confirmationGate is configured', async () => {
  const writeList = z.object({ tools: z.array(z.object({ name: z.string(), annotations: z.object({ destructiveHint: z.boolean() }) })) })
    .parse(await call('tools/list', undefined, ownerAccess));
  expect(writeList.tools.find((entry) => entry.name === 'delete_space')?.annotations.destructiveHint).toBe(true);
  expect(writeList.tools.find((entry) => entry.name === 'purge_part')?.annotations.destructiveHint).toBe(true);

  const readOnly: Access = { ...ownerAccess, scopes: new Set(['read']) };
  const readList = z.object({ tools: z.array(z.object({ name: z.string() })) })
    .parse(await call('tools/list', undefined, readOnly));
  expect(readList.tools.map((entry) => entry.name)).not.toContain('delete_space');
  expect(readList.tools.map((entry) => entry.name)).not.toContain('purge_part');
  expect((await callTool('delete_space', { spaceId }, readOnly)).error).toMatchObject({ code: 'access_denied' });

  const purgeOnly = createCore(baseStore, { confirmationGate: gate });
  const purgeList = z.object({ tools: z.array(z.object({ name: z.string() })) })
    .parse(await purgeOnly('tools/list', undefined, ownerAccess));
  expect(purgeList.tools.map((entry) => entry.name)).toContain('purge_part');
  expect(purgeList.tools.map((entry) => entry.name)).not.toContain('delete_space');
});

it('requires owner role and out-of-band space-name approval before delete_space runs once', async () => {
  await addAndTrashPart('ゴミ箱パーツ');
  await callTool('add_part', { spaceId, cubeType: 'foot_switch', name: '有効パーツ' });

  roleOverride = 'editor';
  expect((await callTool('delete_space', { spaceId })).error).toMatchObject({ code: 'access_denied' });
  roleOverride = 'owner';

  const issued = promptSchema.parse((await callTool('delete_space', { spaceId })).result);
  expect(issued.confirmUrl).toBe(`https://mcp.conflux.test/confirm/${issued.confirmationId}`);
  expect(issued.expiresAt).toBe(nowMs + CONFIRMATION_TTL_MS);
  expect(issued.summary).toMatchObject({
    action: 'delete_space',
    spaceId,
    spaceName: 'スペース1',
    activePartCount: 1,
    trashedPartCount: 1,
  });
  expect(deletedSpaces).toEqual([]);

  // Pending challenge cannot execute deletion.
  expect((await callTool('delete_space', { spaceId, confirmationId: issued.confirmationId })).error)
    .toMatchObject({ code: 'confirmation_pending', confirmUrl: issued.confirmUrl });
  expect(deletedSpaces).toEqual([]);

  // Browser inspection and approval enforce uid and exact space name.
  await expect(gate.inspect(issued.confirmationId, 'other-user')).rejects.toMatchObject({
    details: { code: 'confirmation_mismatch' },
  });
  const view = await gate.inspect(issued.confirmationId, ownerAccess.uid);
  expect(view.status).toBe('pending');
  expect(view.requiresSpaceNameConfirmation).toBe(true);

  await expect(gate.approve(issued.confirmationId, { uid: 'other-user', spaceNameConfirmation: 'スペース1' }))
    .rejects.toMatchObject({ details: { code: 'confirmation_mismatch' } });
  await expect(gate.approve(issued.confirmationId, { uid: ownerAccess.uid, spaceNameConfirmation: '別の名前' }))
    .rejects.toMatchObject({ details: { code: 'confirmation_name_mismatch' } });

  const approved = await gate.approve(issued.confirmationId, {
    uid: ownerAccess.uid,
    spaceNameConfirmation: 'スペース1',
  });
  expect(approved.status).toBe('approved');

  // Mismatched uid / clientId / action / spaceId are rejected without consuming the approved challenge.
  expect((await callTool('delete_space', { spaceId, confirmationId: issued.confirmationId }, {
    ...ownerAccess,
    uid: 'other-user',
  })).error).toMatchObject({ code: 'confirmation_mismatch' });
  expect((await callTool('delete_space', { spaceId, confirmationId: issued.confirmationId }, {
    ...ownerAccess,
    clientId: 'client-b',
  })).error).toMatchObject({ code: 'confirmation_mismatch' });
  expect((await callTool('purge_part', {
    spaceId,
    partId: 'p1',
    expectedRev: 1,
    confirmationId: issued.confirmationId,
  })).error).toMatchObject({ code: 'confirmation_mismatch' });
  expect((await callTool('delete_space', { spaceId: 'other-space', confirmationId: issued.confirmationId })).error)
    .toMatchObject({ code: 'confirmation_mismatch' });
  expect(deletedSpaces).toEqual([]);

  // Approved challenge is still usable once by the matching uid, clientId, and target.
  const executed = await callTool('delete_space', { spaceId, confirmationId: issued.confirmationId });
  expect(executed.result).toEqual({ spaceId, deleted: true });
  expect(deletedSpaces).toEqual([spaceId]);

  // Replay is rejected.
  expect((await callTool('delete_space', { spaceId, confirmationId: issued.confirmationId })).error)
    .toMatchObject({ code: 'confirmation_consumed' });
  expect(deletedSpaces).toEqual([spaceId]);
});

it('prevents double execution when the same approved confirmationId is consumed concurrently', async () => {
  const issued = promptSchema.parse((await callTool('delete_space', { spaceId })).result);
  await gate.approve(issued.confirmationId, { uid: ownerAccess.uid, spaceNameConfirmation: 'スペース1' });

  const deleteSpy = vi.spyOn(hostedStore.spaceDeletion!, 'delete');
  const [first, second] = await Promise.all([
    callTool('delete_space', { spaceId, confirmationId: issued.confirmationId }),
    callTool('delete_space', { spaceId, confirmationId: issued.confirmationId }),
  ]);

  const outcomes = [first, second];
  expect(outcomes.filter((entry) => entry.result !== undefined)).toHaveLength(1);
  expect(outcomes.filter((entry) => entry.error !== undefined)).toHaveLength(1);
  expect(outcomes.find((entry) => entry.error !== undefined)?.error).toMatchObject({ code: 'confirmation_consumed' });
  expect(deleteSpy).toHaveBeenCalledTimes(1);
});

it('rejects expired, cancelled, and unknown confirmations without executing deletion', async () => {
  // Expiration after 5 minutes
  const expiring = promptSchema.parse((await callTool('delete_space', { spaceId })).result);
  await gate.approve(expiring.confirmationId, { uid: ownerAccess.uid, spaceNameConfirmation: 'スペース1' });
  nowMs += CONFIRMATION_TTL_MS;
  expect((await gate.inspect(expiring.confirmationId, ownerAccess.uid)).status).toBe('expired');
  expect((await callTool('delete_space', { spaceId, confirmationId: expiring.confirmationId })).error)
    .toMatchObject({ code: 'confirmation_expired' });

  // Browser cancellation
  const cancellable = promptSchema.parse((await callTool('delete_space', { spaceId })).result);
  await gate.cancel(cancellable.confirmationId, ownerAccess.uid);
  expect((await callTool('delete_space', { spaceId, confirmationId: cancellable.confirmationId })).error)
    .toMatchObject({ code: 'confirmation_cancelled' });

  // Explicit invalidation via gate.expire()
  const revocable = promptSchema.parse((await callTool('delete_space', { spaceId })).result);
  await gate.approve(revocable.confirmationId, { uid: ownerAccess.uid, spaceNameConfirmation: 'スペース1' });
  expect(await gate.expire(revocable.confirmationId)).toBe(true);
  expect((await callTool('delete_space', { spaceId, confirmationId: revocable.confirmationId })).error)
    .toMatchObject({ code: 'confirmation_expired' });

  // Unknown confirmation ID
  expect((await callTool('delete_space', { spaceId, confirmationId: 'missing-id' })).error)
    .toMatchObject({ code: 'confirmation_not_found' });

  expect(deletedSpaces).toEqual([]);
});

it('enforces trash state, revision binding, and single-use approval for purge_part', async () => {
  const added = await callTool('add_part', { spaceId, cubeType: 'foot_switch', name: 'アクティブパーツ' });
  const { partId: activeId } = z.object({ partId: z.string() }).parse(added.result);

  // Active part cannot be purged.
  expect((await callTool('purge_part', { spaceId, partId: activeId, expectedRev: 1 })).error)
    .toMatchObject({ code: 'part_not_trashed' });
  expect((await callTool('purge_part', { spaceId, partId: 'missing-part', expectedRev: 1 })).error)
    .toMatchObject({ code: 'part_not_found' });

  const { partId, rev } = await addAndTrashPart('削除予定パーツ');

  // Stale revision is rejected before issuing confirmation.
  expect((await callTool('purge_part', { spaceId, partId, expectedRev: rev + 1 })).error)
    .toMatchObject({ code: 'revision_conflict', rev });

  // Viewer cannot issue confirmation.
  roleOverride = 'viewer';
  expect((await callTool('purge_part', { spaceId, partId, expectedRev: rev })).error)
    .toMatchObject({ code: 'access_denied' });
  roleOverride = 'editor';

  const issued = promptSchema.parse((await callTool('purge_part', { spaceId, partId, expectedRev: rev })).result);
  expect(issued.summary).toMatchObject({
    action: 'purge_part',
    spaceId,
    spaceName: 'スペース1',
    partId,
    partName: '削除予定パーツ',
    cubeType: 'foot_switch',
    expectedRev: rev,
  });

  const view = await gate.inspect(issued.confirmationId, ownerAccess.uid);
  expect(view.requiresSpaceNameConfirmation).toBe(false);
  await gate.approve(issued.confirmationId, { uid: ownerAccess.uid });

  // Target mismatch on partId or expectedRev is rejected without purging.
  expect((await callTool('purge_part', {
    spaceId,
    partId: activeId,
    expectedRev: rev,
    confirmationId: issued.confirmationId,
  })).error).toMatchObject({ code: 'confirmation_mismatch' });
  expect((await callTool('purge_part', {
    spaceId,
    partId,
    expectedRev: rev + 1,
    confirmationId: issued.confirmationId,
  })).error).toMatchObject({ code: 'confirmation_mismatch' });

  // Successful single-use purge removes the part permanently from trash.
  expect((await callTool('purge_part', {
    spaceId,
    partId,
    expectedRev: rev,
    confirmationId: issued.confirmationId,
  })).result).toEqual({ partId, purged: true });
  expect((await callTool('list_trash', { spaceId })).result).toEqual({ parts: [] });
  expect((await callTool('get_part', { spaceId, partId })).error).toMatchObject({ code: 'part_not_found' });
  expect((await callTool('restore_part', { spaceId, partId })).error).toMatchObject({ code: 'part_not_found' });

  // Replay fails.
  expect((await callTool('purge_part', {
    spaceId,
    partId,
    expectedRev: rev,
    confirmationId: issued.confirmationId,
  })).error).toMatchObject({ code: 'confirmation_consumed' });
});

it('refuses purge_part when part revision changes while confirmation is pending', async () => {
  const { partId, rev } = await addAndTrashPart('競合テストパーツ');
  const issued = promptSchema.parse((await callTool('purge_part', { spaceId, partId, expectedRev: rev })).result);
  await gate.approve(issued.confirmationId, { uid: ownerAccess.uid });

  // Another session restores the part (incrementing rev from 2 to 3).
  await callTool('restore_part', { spaceId, partId });

  expect((await callTool('purge_part', {
    spaceId,
    partId,
    expectedRev: rev,
    confirmationId: issued.confirmationId,
  })).error).toMatchObject({ code: 'revision_conflict', rev: rev + 1 });
  expect((await callTool('get_part', { spaceId, partId })).result).toMatchObject({ rev: rev + 1 });
});
