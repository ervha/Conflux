import { randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { applyChanges, applyEdits, changeTarget, coalesce } from '@/data/changes';
import { decodeSpaceFile } from '@/data/io';
import { DEFAULT_SPACE_NAME, isExpired, orderedParts, randomToken } from '@/data/model';
import { idSchema, savedPartShapeSchema } from '@/domain';
import { ToolError, type SpaceSnapshot, type SpaceStore, type SpaceSummary } from '@/mcp/storage';

const partRecord = z.strictObject({
  part: savedPartShapeSchema,
  rev: z.int().positive(),
  deletedAt: z.int().nonnegative().nullable(),
});

const spaceRecord = z.strictObject({
  id: idSchema,
  name: z.string(),
  memos: z.record(z.string(), z.string()),
  parts: z.array(partRecord),
}).refine((space) =>
  space.parts.every(({ part }) => part.spaceId === space.id) &&
  new Set(space.parts.map(({ part }) => part.id)).size === space.parts.length,
);

const metadataSchema = z.object({ version: z.literal(1), spaces: z.array(z.object({ id: idSchema, name: z.string() })) });

const fileSchema = z.strictObject({ version: z.literal(1), spaces: z.array(spaceRecord) })
  .refine(({ spaces }) => new Set(spaces.map(({ id }) => id)).size === spaces.length);

type SpaceRecord = z.infer<typeof spaceRecord>;
type StoreFile = z.infer<typeof fileSchema>;

const errorCode = z.object({ code: z.string() });
function hasCode(error: unknown, code: string) {
  const parsed = errorCode.safeParse(error);
  return parsed.success && parsed.data.code === code;
}

function summary(space: Pick<SpaceRecord, 'id' | 'name'>): SpaceSummary {
  return { id: space.id, name: space.name, role: 'owner', state: 'ready' };
}

function snapshot(space: SpaceRecord, now: number): SpaceSnapshot {
  const parts: SpaceSnapshot['content']['parts'] = new Map(space.parts
    .filter(({ deletedAt }) => deletedAt === null).map(({ part }) => [part.id, part]));
  return {
    summary: summary(space),
    content: { name: space.name, parts, memos: space.memos },
    revisions: new Map(space.parts.map(({ part, rev }) => [part.id, rev])),
    trash: new Map(space.parts.flatMap(({ part, deletedAt }) =>
      deletedAt !== null && !isExpired(deletedAt, now) ? [[part.id, { part, deletedAt }]] : [])),
  };
}

export async function openJsonStore(filename: string, seedFile?: string): Promise<SpaceStore> {
  const absolute = resolve(filename);
  const directory = await realpath(dirname(absolute));
  const candidate = join(directory, basename(absolute));
  const path = await realpath(candidate).catch((error: unknown) => {
    if (hasCode(error, 'ENOENT')) return candidate;
    throw error;
  });

  async function load() {
    const raw = await readFile(path, 'utf8');
    return fileSchema.parse(JSON.parse(raw));
  }

  async function save(file: StoreFile) {
    const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(file), { mode: 0o600, flag: 'wx', flush: true });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function exclusive<T>(run: () => Promise<T>): Promise<T> {
    const lock = path + '.lock';
    try {
      await mkdir(lock, { mode: 0o700 });
    } catch (error) {
      if (!hasCode(error, 'EEXIST')) throw error;
      throw new ToolError({ code: 'store_busy', message: '保存ファイルを使用中です。時間をおいて再試行してください。' });
    }
    try {
      return await run();
    } finally {
      await rmdir(lock);
    }
  }

  try {
    await load();
    if (seedFile) throw new Error('初期化用のファイルは、保存ファイルが存在しない場合に指定できます。');
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) throw error;
    await exclusive(async () => {
      const existing = await load().catch((error: unknown) => {
        if (hasCode(error, 'ENOENT')) return undefined;
        throw error;
      });
      if (existing) {
        if (seedFile) throw new Error('保存ファイルは初期化済みです。');
        return;
      }
      const space: SpaceRecord = { id: randomToken(), name: DEFAULT_SPACE_NAME, memos: {}, parts: [] };
      if (seedFile) {
        const parsed = await decodeSpaceFile(await readFile(seedFile));
        if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
        space.id = parsed.space.id;
        space.name = parsed.space.name;
        space.memos = { ...parsed.space.memos };
        space.parts = parsed.space.parts.map((part) => ({ part, rev: 1, deletedAt: null }));
      }
      await save({ version: 1, spaces: [space] });
    });
  }

  function find(file: StoreFile, id: string) {
    const space = file.spaces.find((space) => space.id === id);
    if (!space) throw new ToolError({ code: 'space_not_found', message: 'スペースが見つかりません。' });
    return space;
  }

  return {
    async list() {
      const raw = await readFile(path, 'utf8');
      return metadataSchema.parse(JSON.parse(raw)).spaces.map(summary);
    },
    async read(_uid, id) {
      return snapshot(find(await load(), id), Date.now());
    },
    async readDetails(_uid, id, { includeParts, includeMemos }) {
      const details = snapshot(find(await load(), id), Date.now());
      const { summary, content } = details;
      return {
        summary,
        totalParts: content.parts.size,
        ...(includeParts && { parts: orderedParts(content) }),
        ...(includeMemos && { memos: content.memos }),
      };
    },
    async readPart(_uid, id, partId) {
      const entry = find(await load(), id).parts.find(({ part }) => part.id === partId);
      if (entry?.deletedAt === null) return { part: entry.part, rev: entry.rev };
    },
    mutate(_uid, id, plan) {
      return exclusive(async () => {
        const file = await load();
        const record = find(file, id);
        const now = Date.now();
        const space = snapshot(record, now);
        const mutation = plan(space, now);
        const changes = coalesce(mutation.changes);
        if (changes.length === 0) return mutation.result;

        const next = applyChanges(space.content, changes);
        const records = new Map(record.parts.filter(({ deletedAt }) => deletedAt === null || !isExpired(deletedAt, now))
          .map((entry) => [entry.part.id, entry]));
        for (const change of changes) {
          if (change.t === 'memo' || change.t === 'rename') continue;
          const id = changeTarget(change);
          const previous = records.get(id);
          if (change.t === 'purge') {
            records.delete(id);
          } else if (change.t === 'trash' && previous) {
            records.set(id, {
              part: change.edits?.length ? applyEdits(previous.part, change.edits) : previous.part,
              rev: previous.rev + 1,
              deletedAt: now,
            });
          } else {
            const part = change.t === 'create' ? change.part : next.parts.get(id);
            if (!part) throw new Error('変更後のパーツが見つかりません。');
            records.set(id, {
              part, rev: (previous?.rev ?? 0) + 1,
              deletedAt: change.t === 'create' && change.trashed ? now : null,
            });
          }
        }
        record.name = next.name;
        record.memos = { ...next.memos };
        record.parts = [...records.values()];
        await save(file);
        return mutation.result;
      });
    },
  };
}
