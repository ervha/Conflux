import { z } from 'zod';
import { savedPartShapeSchema } from '@/domain';
import { encodePartForFirestore } from '@/data/codec';
import { orderedParts, type SpaceContent } from '@/data/model';
import { readStreamBytes } from '@/data/streamBytes';

export const SNAPSHOT_VERSION = 1;
export const PAYLOAD_ENCODING = 'gzip';
export const MAX_PAYLOAD_BYTES = 512 * 1024;
const MAX_JSON_BYTES = 5 * 1024 * 1024;

const snapshotSchema = z.object({
  format: z.literal('conflux-snapshot'),
  version: z.literal(SNAPSHOT_VERSION),
  space: z.object({
    name: z.string(),
    memos: z.record(z.string(), z.string()),
    parts: z.array(z.object({ id: z.string().min(1) }).passthrough()),
  }),
});

export async function encodeSnapshot(content: SpaceContent) {
  const { name, memos } = content;
  const parts = orderedParts(content);
  const snapshot = snapshotSchema.parse({
    format: 'conflux-snapshot',
    version: SNAPSHOT_VERSION,
    space: { name, memos, parts: parts.map((part) => ({ ...encodePartForFirestore(part), id: part.id })) },
  });
  const json = new TextEncoder().encode(JSON.stringify(snapshot));
  if (json.byteLength > MAX_JSON_BYTES) throw new Error('版の展開後のデータは 5 MiB までです。');
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream(PAYLOAD_ENCODING));
  const bytes = await readStreamBytes(stream.getReader());
  if (bytes.byteLength > MAX_PAYLOAD_BYTES) throw new Error('版の圧縮後のデータは 512 KiB までです。');
  const channels = new Set([
    ...Object.keys(memos),
    ...parts.flatMap(({ connects }) => Object.values(connects).map(({ channel }) => String(channel))),
  ]);
  return { bytes, spaceName: name, partCount: parts.length, memoCount: Object.keys(memos).length, channelCount: channels.size };
}

export async function decodeSnapshot(spaceId: string, bytes: Uint8Array): Promise<SpaceContent> {
  if (bytes.byteLength > MAX_PAYLOAD_BYTES) throw new Error('版の圧縮後のデータは 512 KiB までです。');
  const stream = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream(PAYLOAD_ENCODING));
  const json = await readStreamBytes(stream.getReader(), MAX_JSON_BYTES);
  const raw: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  const { space } = snapshotSchema.parse(raw);
  const parts = space.parts.map((part) => savedPartShapeSchema.parse({ ...part, spaceId }));
  const byId = new Map(parts.map((part) => [part.id, part]));
  if (byId.size !== parts.length) throw new Error('版に同じ ID のパーツが複数あります。');
  return { name: space.name, memos: space.memos, parts: byId };
}
