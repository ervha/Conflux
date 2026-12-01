import { z } from 'zod';
import { channelMatrix, planReplace, planShift, spaceStats } from '@/analysis/channels';
import { diagnose, healthScore } from '@/analysis/diagnostics';
import { applyChanges, applyEdits, type Change } from '@/data/changes';
import { toChanges, toChannelMemos } from '@/data/commands';
import { diffParts } from '@/data/diffHistory';
import { parseSpaceExport, serializeSpaceExport, SPACE_EXPORT_FORMAT, SPACE_EXPORT_VERSION } from '@/data/spaceJson';
import { canEditWith, isExpired, orderedParts, randomId, randomToken, TRASH_RETENTION_MS, type InviteInfo } from '@/data/model';
import {
  channelSchema, checkPart, createPart, cubeTypeSchema, getConnectLabel,
  getCubeLabel, idSchema, partShapeSchema, sortConnectRows, spaceSchema, type Part,
} from '@/domain';
import { arrangeNodes } from '@/layout';
import { gameConstraints } from './resources';
import { maxSimulationParts, operationsSchema, simulate } from './simulation';
import { type ConfirmationGate, type ConfirmationReceipt } from './confirmation';
import { ToolError, type InviteStore, type SpaceCreationStore, type SpaceDeletionStore, type Mutation, type MutationSelection, type SpaceSnapshot, type SpaceStore } from './storage';

export type Scope = 'read' | 'write';

interface ToolContext {
  readonly store: SpaceStore;
  readonly uid: string;
  readonly clientId: string | null;
}

function tool<S extends z.ZodObject>(
  scope: Scope, description: string, schema: S,
  run: (input: z.infer<S>, context: ToolContext) => unknown,
  destructiveHint = false,
) {
  return {
    scope,
    description,
    inputSchema: z.toJSONSchema(schema, { io: 'input' }),
    annotations: { readOnlyHint: scope === 'read', destructiveHint },
    async call(input: unknown, context: ToolContext): Promise<unknown> {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        throw new ToolError({ code: 'invalid_arguments', message: '引数を確認してください。', issues: parsed.error.issues });
      }
      return run(parsed.data, context);
    },
  };
}

const spaceId = idSchema;
const spaceArgs = { spaceId };
const spaceName = spaceSchema.shape.name.trim().max(100);
const partArgs = { ...spaceArgs, partId: idSchema };
const partRevisionArgs = { partId: idSchema, expectedRev: z.int().positive() };
const revisionArgs = { ...spaceArgs, ...partRevisionArgs };
const channelMove = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('shift'), from: channelSchema.optional(), to: channelSchema.optional(), offset: z.int() }),
  z.strictObject({ kind: z.literal('replace'), from: channelSchema, to: channelSchema }),
]);
const patch = z.record(z.string(), z.json()).describe(
  '変更する項目。名前、説明、座標、初期状態（送受信の有効・無効は isConnectEnabled）、固有パラメータ、tags、connects を指定できます。tags と connects はマップ全体を指定します。'
);

function partView(part: Part, summaryOnly: boolean) {
  const { connects, ...rest } = part;
  const common = { ...rest, label: getCubeLabel(part.cubeType) };
  if (summaryOnly) return common;
  return {
    ...common,
    connects,
    connectLabels: Object.fromEntries(sortConnectRows(connects).map((row) => [row.id, getConnectLabel(row.type)])),
  };
}

function validation(input: unknown) {
  const checked = checkPart(input);
  return checked.ok ? { ok: true, partIssues: [] } : { ok: false, partIssues: checked.issues };
}

function requireValid(input: unknown): Part {
  const checked = checkPart(input);
  if (checked.ok) return checked.part;
  throw new ToolError({ code: 'invalid_part', message: 'パーツの検証に失敗しました。', partIssues: checked.issues });
}

function patchPart(part: Part, fields: Record<string, unknown>): Part {
  const immutable = new Set(['id', 'spaceId', 'order', 'cubeType']);
  const variant = partShapeSchema.options.find((option) => option.shape.cubeType.value === part.cubeType);
  for (const key of Object.keys(fields)) {
    if (!variant || immutable.has(key) || !Object.hasOwn(variant.shape, key)) {
      throw new ToolError({ code: 'invalid_field', message: '変更できない項目です。', field: key });
    }
  }

  // diffParts uses ordinary object maps and FieldEdit paths.
  for (const key of ['tags', 'connects']) {
    const map = fields[key];
    if (map && typeof map === 'object' && Object.keys(map).some((id) => Object.hasOwn(Object.prototype, id) || id === 'prototype')) {
      throw new ToolError({ code: 'invalid_field', message: '予約済みのキーを指定しています。', field: key });
    }
  }
  return requireValid({ ...part, ...fields });
}

function missingPart(): never {
  throw new ToolError({ code: 'part_not_found', message: 'パーツが見つかりません。' });
}

function revisionConflict(rev: number, deleted: boolean, latest?: Part): never {
  throw new ToolError({
    code: 'revision_conflict', message: 'パーツの版が変わりました。', rev,
    deleted, part: latest && partView(latest, false),
  });
}

function getPart(space: SpaceSnapshot, id: string, expectedRev?: number) {
  const part = space.content.parts.get(id);
  const rev = space.revisions.get(id);
  if (expectedRev !== undefined && rev !== undefined && (expectedRev !== rev || !part)) {
    revisionConflict(rev, !part, part ?? space.trash.get(id)?.part);
  }
  if (!part || rev === undefined) return missingPart();
  return { part, rev };
}

function mutate<T>(
  { store, uid }: ToolContext, id: string, plan: (space: SpaceSnapshot, now: number) => Mutation<T>,
  selection?: MutationSelection,
) {
  return store.mutate(uid, id, (space, now) => {
    if (space.summary.state !== 'ready' || !canEditWith(space.summary.role)) {
      throw new ToolError({ code: 'access_denied', message: 'このスペースを変更できません。' });
    }
    return plan(space, now);
  }, selection);
}

function channelPlan({ content }: SpaceSnapshot, move: z.infer<typeof channelMove>) {
  const parts = orderedParts(content);
  const memos = toChannelMemos(content.memos);
  return move.kind === 'shift' ? planShift(parts, memos, move) : planReplace(parts, memos, move.from, move.to);
}

function stats(parts: readonly Part[]) {
  const result = spaceStats(parts);
  return { ...result, cubeCounts: Object.fromEntries(result.cubeCounts) };
}

const addPartArgs = { cubeType: cubeTypeSchema, name: z.string(), fields: patch.optional() };
const updatePartArgs = { ...partRevisionArgs, cubeType: cubeTypeSchema.optional(), fields: patch.optional() };
const batchOperation = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), ...addPartArgs }),
  z.strictObject({ kind: z.literal('update'), ...updatePartArgs }),
  z.strictObject({ kind: z.literal('trash'), ...partRevisionArgs }),
]);

function planAddPart(spaceId: string, args: z.infer<z.ZodObject<typeof addPartArgs>>, { content, revisions }: SpaceSnapshot) {
  let id = randomId();
  while (revisions.has(id)) id = randomId();
  const initial = createPart({ id, spaceId, cubeType: args.cubeType, name: args.name, order: 'a0' });
  const part = patchPart(initial, args.fields ?? {});
  return {
    changes: toChanges(content, spaceId, { type: 'addPart', part }),
    result: { partId: id, rev: 1, partIssues: [] },
  };
}

function planUpdatePart(spaceId: string, args: z.infer<z.ZodObject<typeof updatePartArgs>>, space: SpaceSnapshot) {
  const { content } = space;
  const { part, rev } = getPart(space, args.partId, args.expectedRev);
  const [change] = args.cubeType === undefined ? [] :
    toChanges(content, spaceId, { type: 'changeCubeType', id: part.id, cubeType: args.cubeType });
  const changed = change?.t === 'update' ? applyEdits(part, change.edits) : part;
  const next = patchPart(changed, args.fields ?? {});
  const edits = diffParts(part, next);
  return {
    changes: toChanges(content, spaceId, { type: 'editPart', id: part.id, edits }),
    result: { partId: part.id, rev: rev + Number(edits.length > 0), partIssues: [] },
  };
}

function planDeletePart(spaceId: string, args: z.infer<z.ZodObject<typeof partRevisionArgs>>, space: SpaceSnapshot, now: number) {
  const { part, rev } = getPart(space, args.partId, args.expectedRev);
  return {
    changes: toChanges(space.content, spaceId, { type: 'deletePart', id: part.id }),
    result: { partId: part.id, rev: rev + 1, deletedAt: now, expireAt: now + TRASH_RETENTION_MS },
  };
}

export const tools = {
  list_spaces: tool('read', 'アクセスできるスペースの概要を取得します。', z.strictObject({}),
    async (_, { store, uid }) => ({ spaces: await store.list(uid) })),

  list_trash: tool('read', 'ごみ箱のパーツの概要と削除日時を取得します。', z.strictObject(spaceArgs),
    async ({ spaceId }, { store, uid }) => {
      const { trash } = await store.read(uid, spaceId);
      return { parts: [...trash.values()].map(({ part, deletedAt }) => ({
        partId: part.id, name: part.name, cubeType: part.cubeType, deletedAt,
        expireAt: deletedAt + TRASH_RETENTION_MS,
      })) };
    }),

  rename_space: tool('write', 'スペースの名前を変更します。', z.strictObject({ ...spaceArgs, name: spaceName }),
    ({ spaceId, name }, ctx) => mutate(ctx, spaceId, ({ content, summary }) => {
      if (summary.role !== 'owner') {
        throw new ToolError({ code: 'access_denied', message: 'スペース名を変更できるのはオーナーのみです。' });
      }
      return { changes: toChanges(content, spaceId, { type: 'renameSpace', name }), result: { spaceId, name } };
    })),

  export_space: tool('read', 'スペースを conflux-space バージョン 1 の JSON として取得します。',
    z.strictObject(spaceArgs), async ({ spaceId }, { store, uid }) => {
      const { content } = await store.read(uid, spaceId);
      return serializeSpaceExport(content);
    }),

  get_space: tool('read', 'スペースの概要と統計を取得します。詳細の有無を指定してください。',
    z.strictObject({
      ...spaceArgs, includeParts: z.boolean(), includeMemos: z.boolean(), summaryOnly: z.boolean().optional(),
    }).refine((args) => !args.includeParts || args.summaryOnly !== undefined, {
      message: 'パーツを取得するときは summaryOnly を指定してください。',
    }),
    async (args, { store, uid }) => {
      const { summary, totalParts, parts, memos } = await store.readDetails(uid, args.spaceId, args);
      return {
        ...summary, stats: parts ? stats(parts) : { totalParts },
        ...(parts && { parts: parts.map((part) => partView(part, args.summaryOnly === true)) }),
        ...(memos && { memos }),
      };
    }),

  list_parts: tool('read', '条件に合うパーツを並び順に取得します。summaryOnly で行の省略を指定します。',
    z.strictObject({
      ...spaceArgs, summaryOnly: z.boolean(), cubeType: cubeTypeSchema.optional(),
      channel: channelSchema.optional(), tag: z.string().optional(), nameContains: z.string().optional(),
    }),
    async (args, { store, uid }) => {
      const { content } = await store.read(uid, args.spaceId);
      return { parts: orderedParts(content)
        .filter((part) => (
          (args.cubeType === undefined || part.cubeType === args.cubeType) &&
          (args.channel === undefined || Object.values(part.connects).some((row) => row.channel === args.channel)) &&
          (args.tag === undefined || Object.hasOwn(part.tags, args.tag)) &&
          (args.nameContains === undefined || part.name.includes(args.nameContains))
        ))
        .map((part) => partView(part, args.summaryOnly)) };
    }),

  get_part: tool('read', 'パーツの詳細、現在の版、検証結果を取得します。', z.strictObject(partArgs),
    async (args, { store, uid }) => {
      const { part, rev } = await store.readPart(uid, args.spaceId, args.partId) ?? missingPart();
      return { part: partView(part, false), rev, ...validation(part) };
    }),

  validate_part: tool('read', '現在のパーツ検証規則を適用します。',
    z.strictObject({ part: z.record(z.string(), z.json()) }), ({ part }) => validation(part)),

  diagnose_circuit: tool('read', '回路の診断、チャンネル状況、統計を取得します。', z.strictObject(spaceArgs),
    async (args, { store, uid }) => {
      const { content } = await store.read(uid, args.spaceId);
      const parts = orderedParts(content);
      const diagnostics = diagnose(parts);
      const memos = toChannelMemos(content.memos);
      return { diagnostics, healthScore: healthScore(diagnostics), stats: stats(parts), channelMatrix: channelMatrix(parts, memos) };
    }),

  check_game_constraints: tool('read', '実機で確認済みの制約と未確認の項目を取得します。',
    z.strictObject({}), () => gameConstraints()),

  simulate_circuit: tool('read', '回路を1回の呼び出しでシミュレートします。spaceId と parts のどちらかを指定してください。',
    z.strictObject({
      spaceId: spaceId.optional(), parts: z.array(partShapeSchema).max(maxSimulationParts).optional(),
      operations: operationsSchema, seed: z.int().min(0).max(0xffffffff).default(0),
    }).refine(({ spaceId, parts }) => (spaceId === undefined) !== (parts === undefined)),
    async (args, { store, uid }) => {
      const parts = args.spaceId === undefined ? (args.parts ?? []) :
        orderedParts((await store.read(uid, args.spaceId)).content);
      return simulate(parts, args.operations, args.seed);
    }),

  add_part: tool('write', 'パーツを作成し、スペースの末尾に追加します。',
    z.strictObject({ ...spaceArgs, ...addPartArgs }),
    (args, ctx) => mutate(ctx, args.spaceId, (space) => planAddPart(args.spaceId, args, space), { kind: 'last-part' })),

  update_part: tool('write', '指定した版のパーツを編集します。種別の変更後に fields を適用します。',
    z.strictObject({ ...spaceArgs, ...updatePartArgs }),
    (args, ctx) => mutate(ctx, args.spaceId, (space) => planUpdatePart(args.spaceId, args, space), { kind: 'parts', ids: [args.partId] }), true),

  delete_part: tool('write', '指定した版のパーツをごみ箱に移します。', z.strictObject(revisionArgs),
    (args, ctx) => mutate(ctx, args.spaceId, (space, now) => planDeletePart(args.spaceId, args, space, now), { kind: 'parts', ids: [args.partId] }), true),

  batch_update_parts: tool('write', 'パーツの追加・更新・ごみ箱移動をまとめて適用します。エラー時は一括で取り消します。',
    z.strictObject({ ...spaceArgs, operations: z.array(batchOperation).min(1).max(100) }),
    ({ spaceId, operations }, ctx) => mutate(ctx, spaceId, (space, now) => {
      const targets = operations.flatMap((operation) => operation.kind === 'add' ? [] : [operation.partId]);
      if (new Set(targets).size !== targets.length) {
        throw new ToolError({ code: 'duplicate_part', message: '同じパーツを複数回指定できません。' });
      }
      const changes: Change[] = [];
      const results = [];
      const revisions = new Map(space.revisions);
      let content = space.content;
      for (const operation of operations) {
        const snapshot = { ...space, content, revisions };
        const plan = operation.kind === 'add' ? planAddPart(spaceId, operation, snapshot)
          : operation.kind === 'update' ? planUpdatePart(spaceId, operation, snapshot)
          : planDeletePart(spaceId, operation, snapshot, now);
        changes.push(...plan.changes);
        results.push({ kind: operation.kind, ...plan.result });
        content = applyChanges(content, plan.changes);
        revisions.set(plan.result.partId, plan.result.rev);
      }
      return { changes, result: { results } };
    }), true),

  restore_part: tool('write', '保持期限内のパーツをごみ箱から復元します。', z.strictObject(partArgs),
    (args, ctx) => mutate(ctx, args.spaceId, (space, now) => {
      const entry = space.trash.get(args.partId);
      const rev = space.revisions.get(args.partId);
      if (!entry || rev === undefined || isExpired(entry.deletedAt, now)) return missingPart();
      return {
        changes: toChanges(space.content, args.spaceId, { type: 'restorePart', part: entry.part }),
        result: { part: partView(entry.part, false), rev: rev + 1 },
      };
    })),

  set_channel_memo: tool('write', 'チャンネルのメモを更新します。空文字列または null で削除します。',
    z.strictObject({ ...spaceArgs, channel: channelSchema, text: z.string().nullable() }),
    (args, ctx) => mutate(ctx, args.spaceId, ({ content }) => {
      const changes = toChanges(content, args.spaceId, { type: 'setMemo', ch: args.channel, text: args.text });
      const [change] = changes;
      const text = change?.t === 'memo' ? change.text : content.memos[String(args.channel)] ?? null;
      return { changes, result: { channel: args.channel, text } };
    }), true),

  plan_channel_move: tool('read', 'チャンネル変更で動く行やメモ、衝突するメモを確認します。',
    z.strictObject({ ...spaceArgs, move: channelMove }),
    async (args, { store, uid }) => {
      const plan = channelPlan(await store.read(uid, args.spaceId), args.move);
      return { ...plan, memoMoves: Object.fromEntries(plan.memoMoves) };
    }),

  apply_channel_move: tool('write', 'チャンネルを変更します。メモが衝突する場合は、移動先ごとに残すメモを指定します。',
    z.strictObject({
      ...spaceArgs, move: channelMove,
      memoChoices: z.array(z.strictObject({ channel: channelSchema, text: z.string() })).optional(),
    }),
    (args, ctx) => mutate(ctx, args.spaceId, (space) => {
      const plan = channelPlan(space, args.move);
      const memoChoices = new Map(args.memoChoices?.map(({ channel, text }) => [channel, text]));
      const unresolved = plan.memoConflicts.filter(({ channel }) => !memoChoices.has(channel));
      if (unresolved.length > 0) {
        throw new ToolError({ code: 'memo_conflict', message: '衝突したメモの選択が必要です。', conflicts: unresolved });
      }
      const changes = toChanges(space.content, args.spaceId, { type: 'applyChannelPlan', plan, memoChoices });
      return {
        changes,
        result: { updatedParts: changes.filter(({ t }) => t === 'update').length, changedRows: plan.rowChanges.length },
      };
    }), true),

  auto_layout: tool('write', '回路を自動整列し、パーツの座標を更新します。', z.strictObject(spaceArgs),
    (args, ctx) => mutate(ctx, args.spaceId, ({ content }) => {
      const positions = arrangeNodes(orderedParts(content));
      const changes = toChanges(content, args.spaceId, { type: 'autoLayout', positions });
      return { changes, result: { updatedParts: changes.length } };
    }), true),
};

export function spaceCreationTools(store: SpaceCreationStore) {
  return {
    create_space: tool('write', '空のスペースを作成します。', z.strictObject({ name: spaceName }),
      async ({ name }, { uid }) => {
        const id = randomToken();
        await store.create(uid, { id, name, parts: [], memos: {} });
        return { spaceId: id };
      }),
    import_space: tool('write', 'conflux-space バージョン 1 の JSON から新しいスペースを作成します。',
      z.strictObject({ data: z.object({
        format: z.literal(SPACE_EXPORT_FORMAT),
        version: z.literal(SPACE_EXPORT_VERSION),
        space: z.object({ name: spaceName, memos: z.record(z.string(), z.string()), parts: z.array(z.json()) }),
      }) }),
      async ({ data }, { uid }) => {
        const parsed = parseSpaceExport(data);
        if (!parsed.ok) {
          throw new ToolError({ code: 'invalid_space', message: 'スペースの検証に失敗しました。', issues: parsed.errors });
        }
        await store.create(uid, parsed.space);
        return { spaceId: parsed.space.id };
      }),
  };
}

function maskInviteToken(token: string) {
  const visible = Math.min(4, Math.floor(token.length / 2));
  return '****' + token.slice(token.length - visible);
}

function inviteMetadata({ spaceId, role, expiresAt, revokedAt, createdBy }: InviteInfo) {
  return { spaceId, role, expiresAt, revokedAt, createdBy };
}

export function inviteTools(store: InviteStore) {
  return {
    list_invites: tool('read', '招待の管理情報を取得します。トークンはマスクして末尾だけを表示します。',
      z.strictObject(spaceArgs), async ({ spaceId }, { uid }) => ({
        invites: (await store.list(uid, spaceId)).map((invite) => ({
          ...inviteMetadata(invite),
          maskedToken: maskInviteToken(invite.token),
        })),
      })),
    create_invite: tool('write', '招待を作成します。トークンを含む URL は作成時の応答でのみ取得できます。',
      z.strictObject({ ...spaceArgs, role: z.enum(['editor', 'viewer']) }), async ({ spaceId, role }, { uid }) => {
        const { invite, url } = await store.create(uid, spaceId, role);
        return { ...inviteMetadata(invite), url };
      }),
  };
}

const confirmationIdSchema = z.string().trim().min(1, '確認 ID が空です。');

function requirePurgeablePart(space: SpaceSnapshot, partId: string, expectedRev: number, now: number) {
  if (space.summary.state !== 'ready' || !canEditWith(space.summary.role)) {
    throw new ToolError({ code: 'access_denied', message: 'このスペースを変更できません。' });
  }
  const active = space.content.parts.get(partId);
  const rev = space.revisions.get(partId);
  const trashed = space.trash.get(partId);
  const available = trashed && !isExpired(trashed.deletedAt, now) ? trashed : undefined;
  if (rev !== undefined && expectedRev !== rev) {
    revisionConflict(rev, !active, active ?? available?.part);
  }
  if (active) {
    throw new ToolError({ code: 'part_not_trashed', message: 'ごみ箱に入っていないパーツは完全削除できません。' });
  }
  if (!available || rev === undefined) return missingPart();
  return available;
}

async function executeDeleteSpace(
  ctx: ToolContext,
  deletionStore: SpaceDeletionStore,
  spaceId: string,
  receipt: ConfirmationReceipt,
) {
  if (
    receipt.uid !== ctx.uid ||
    receipt.clientId !== ctx.clientId ||
    receipt.target.action !== 'delete_space' ||
    receipt.target.spaceId !== spaceId
  ) {
    throw new ToolError({ code: 'confirmation_mismatch', message: '確認リクエストの対象が一致しません。' });
  }
  const { summary } = await ctx.store.read(ctx.uid, spaceId);
  if (summary.role !== 'owner') {
    throw new ToolError({ code: 'access_denied', message: 'スペースを削除できるのはオーナーのみです。' });
  }
  await deletionStore.delete(ctx.uid, spaceId);
  return { spaceId, deleted: true };
}

async function executePurgePart(
  ctx: ToolContext,
  spaceId: string,
  partId: string,
  expectedRev: number,
  receipt: ConfirmationReceipt,
) {
  if (
    receipt.uid !== ctx.uid ||
    receipt.clientId !== ctx.clientId ||
    receipt.target.action !== 'purge_part' ||
    receipt.target.spaceId !== spaceId ||
    receipt.target.partId !== partId ||
    receipt.target.expectedRev !== expectedRev
  ) {
    throw new ToolError({ code: 'confirmation_mismatch', message: '確認リクエストの対象が一致しません。' });
  }
  return mutate(ctx, spaceId, (space, now) => {
    requirePurgeablePart(space, partId, expectedRev, now);
    return {
      changes: toChanges(space.content, spaceId, { type: 'purgePart', id: partId }),
      result: { partId, purged: true },
    };
  });
}

export function destructiveTools(gate: ConfirmationGate, spaceDeletion?: SpaceDeletionStore) {
  const purgePart = tool(
    'write',
    'ごみ箱内の指定した版のパーツを完全に削除します。実行前にブラウザでの再確認が必要です。',
    z.strictObject({ ...revisionArgs, confirmationId: confirmationIdSchema.optional() }),
    async ({ spaceId, partId, expectedRev, confirmationId }, ctx) => {
      if (confirmationId === undefined) {
        const space = await ctx.store.read(ctx.uid, spaceId);
        const entry = requirePurgeablePart(space, partId, expectedRev, Date.now());
        return gate.issue({
          uid: ctx.uid,
          clientId: ctx.clientId,
          target: { action: 'purge_part', spaceId, partId, expectedRev },
          summary: {
            action: 'purge_part',
            spaceId,
            spaceName: space.summary.name,
            partId,
            partName: entry.part.name,
            cubeType: entry.part.cubeType,
            expectedRev,
          },
        });
      }
      const receipt = await gate.consume({
        confirmationId,
        uid: ctx.uid,
        clientId: ctx.clientId,
        target: { action: 'purge_part', spaceId, partId, expectedRev },
      });
      return executePurgePart(ctx, spaceId, partId, expectedRev, receipt);
    },
    true,
  );

  if (!spaceDeletion) {
    return { purge_part: purgePart };
  }

  const deleteSpace = tool(
    'write',
    'スペースを削除します。実行前にブラウザでの再確認が必要です。',
    z.strictObject({ ...spaceArgs, confirmationId: confirmationIdSchema.optional() }),
    async ({ spaceId, confirmationId }, ctx) => {
      if (confirmationId === undefined) {
        const { summary, content, trash } = await ctx.store.read(ctx.uid, spaceId);
        if (summary.role !== 'owner') {
          throw new ToolError({ code: 'access_denied', message: 'スペースを削除できるのはオーナーのみです。' });
        }
        return gate.issue({
          uid: ctx.uid,
          clientId: ctx.clientId,
          target: { action: 'delete_space', spaceId },
          summary: {
            action: 'delete_space',
            spaceId,
            spaceName: content.name,
            activePartCount: content.parts.size,
            trashedPartCount: trash.size,
          },
        });
      }
      const receipt = await gate.consume({
        confirmationId,
        uid: ctx.uid,
        clientId: ctx.clientId,
        target: { action: 'delete_space', spaceId },
      });
      return executeDeleteSpace(ctx, spaceDeletion, spaceId, receipt);
    },
    true,
  );

  return { purge_part: purgePart, delete_space: deleteSpace };
}
