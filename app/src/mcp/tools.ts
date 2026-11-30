import { z } from 'zod';
import { channelMatrix, planReplace, planShift, spaceStats } from '@/analysis/channels';
import { diagnose, healthScore } from '@/analysis/diagnostics';
import { applyEdits } from '@/data/changes';
import { toChanges, toChannelMemos } from '@/data/commands';
import { diffParts } from '@/data/diffHistory';
import { canEditWith, isExpired, orderedParts, randomId, TRASH_RETENTION_MS } from '@/data/model';
import {
  channelSchema, checkPart, createPart, cubeTypeSchema, getConnectLabel,
  getCubeLabel, idSchema, partShapeSchema, sortConnectRows, type Part,
} from '@/domain';
import { arrangeNodes } from '@/layout';
import { gameConstraints } from './resources';
import { maxSimulationParts, operationsSchema, simulate } from './simulation';
import { ToolError, type Mutation, type SpaceSnapshot, type SpaceStore } from './storage';

export type Scope = 'read' | 'write';

interface ToolContext {
  readonly store: SpaceStore;
  readonly uid: string;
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
const partArgs = { ...spaceArgs, partId: idSchema };
const revisionArgs = { ...partArgs, expectedRev: z.int().positive() };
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

function getPart(space: SpaceSnapshot, id: string, expectedRev?: number) {
  const part = space.content.parts.get(id);
  const rev = space.revisions.get(id);
  if (expectedRev !== undefined && rev !== undefined && (expectedRev !== rev || !part)) {
    const latest = part ?? space.trash.get(id)?.part;
    throw new ToolError({
      code: 'revision_conflict', message: 'パーツの版が変わりました。', rev,
      deleted: !part, part: latest && partView(latest, false),
    });
  }
  if (!part || rev === undefined) return missingPart();
  return { part, rev };
}

function mutate<T>(
  { store, uid }: ToolContext, id: string, plan: (space: SpaceSnapshot, now: number) => Mutation<T>,
) {
  return store.mutate(uid, id, (space, now) => {
    if (space.summary.state !== 'ready' || !canEditWith(space.summary.role)) {
      throw new ToolError({ code: 'access_denied', message: 'このスペースを変更できません。' });
    }
    return plan(space, now);
  });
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

export const tools = {
  list_spaces: tool('read', 'アクセスできるスペースの概要を取得します。', z.strictObject({}),
    async (_, { store, uid }) => ({ spaces: await store.list(uid) })),

  get_space: tool('read', 'スペースの概要と統計を取得します。詳細の有無を指定してください。',
    z.strictObject({
      ...spaceArgs, includeParts: z.boolean(), includeMemos: z.boolean(), summaryOnly: z.boolean().optional(),
    }).refine((args) => !args.includeParts || args.summaryOnly !== undefined, {
      message: 'パーツを取得するときは summaryOnly を指定してください。',
    }),
    async (args, { store, uid }) => {
      const { summary, content } = await store.read(uid, args.spaceId);
      const parts = orderedParts(content);
      return {
        ...summary, stats: stats(parts),
        ...(args.includeParts && { parts: parts.map((part) => partView(part, args.summaryOnly === true)) }),
        ...(args.includeMemos && { memos: content.memos }),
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
      const { part, rev } = getPart(await store.read(uid, args.spaceId), args.partId);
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
    z.strictObject({ ...spaceArgs, cubeType: cubeTypeSchema, name: z.string(), fields: patch.optional() }),
    (args, ctx) => mutate(ctx, args.spaceId, ({ content, revisions }) => {
      let id = randomId();
      while (revisions.has(id)) id = randomId();
      const initial = createPart({ id, spaceId: args.spaceId, cubeType: args.cubeType, name: args.name, order: 'a0' });
      const part = patchPart(initial, args.fields ?? {});
      return {
        changes: toChanges(content, args.spaceId, { type: 'addPart', part }),
        result: { partId: id, rev: 1, partIssues: [] },
      };
    })),

  update_part: tool('write', '指定した版のパーツを編集します。種別の変更後に fields を適用します。',
    z.strictObject({ ...revisionArgs, cubeType: cubeTypeSchema.optional(), fields: patch.optional() }),
    (args, ctx) => mutate(ctx, args.spaceId, (space) => {
      const { content } = space;
      const { part, rev } = getPart(space, args.partId, args.expectedRev);
      const [change] = args.cubeType === undefined ? [] :
        toChanges(content, args.spaceId, { type: 'changeCubeType', id: part.id, cubeType: args.cubeType });
      const changed = change?.t === 'update' ? applyEdits(part, change.edits) : part;
      const next = patchPart(changed, args.fields ?? {});
      const edits = diffParts(part, next);
      return {
        changes: toChanges(content, args.spaceId, { type: 'editPart', id: part.id, edits }),
        result: { partId: part.id, rev: rev + Number(edits.length > 0), partIssues: [] },
      };
    }), true),

  delete_part: tool('write', '指定した版のパーツをごみ箱に移します。', z.strictObject(revisionArgs),
    (args, ctx) => mutate(ctx, args.spaceId, (space, now) => {
      const { part, rev } = getPart(space, args.partId, args.expectedRev);
      return {
        changes: toChanges(space.content, args.spaceId, { type: 'deletePart', id: part.id }),
        result: { partId: part.id, rev: rev + 1, deletedAt: now, expireAt: now + TRASH_RETENTION_MS },
      };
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

export function getTool(name: string) {
  return Object.entries(tools).find(([key]) => key === name)?.[1];
}
