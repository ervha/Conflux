// スペースの入出力（P15）。
// 1つのスペース（スペース名、パーツ、メモ、タグ）をバージョン付き JSON 形式で書き出し、
// 圧縮形式（.conflux）および同形の素の JSON を P02 検証つきで読み込む。
// 読み込み時は常に ID を振り直して新しいスペースとして追加し、開いているスペースを置き換えない。
import type { Firestore } from 'firebase/firestore';
import {
  checkPart,
  sortConnectRows,
  spaceSchema,
  upgradeLegacyTimer,
  type ConnectRow,
  type Part,
} from '@/domain';
import { assertCanCreateCloudSpace, type AuthState } from './auth';
import type { GuestStore } from './guest/localStore';
import { importGuestSpace } from './guest/migrate';
import {
  DEFAULT_SPACE_NAME,
  orderedParts,
  randomId,
  randomToken,
  type MemoMap,
  type SpaceContent,
} from './model';
import { isOrderKey, keysBetween } from './orderKey';

export const SPACE_EXPORT_FORMAT = 'conflux-space' as const;
export const SPACE_EXPORT_VERSION = 1 as const;
export const CONFLUX_FILE_EXTENSION = '.conflux' as const;
export const SPACE_EXPORT_EXTENSIONS = [CONFLUX_FILE_EXTENSION, '.json'] as const;
export type SpaceExportExtension = (typeof SPACE_EXPORT_EXTENSIONS)[number];
export const MAX_IMPORT_COMPRESSED_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_JSON_BYTES = 20 * 1024 * 1024;

const MAX_IMPORT_ERRORS = 20;
const MEMO_CHANNEL_KEY_RE = /^[1-9]\d{0,2}$/;

export type ExportedPart = Omit<Part, 'id' | 'spaceId'>;

export interface SpaceExportPayload {
  readonly format: typeof SPACE_EXPORT_FORMAT;
  readonly version: typeof SPACE_EXPORT_VERSION;
  readonly exportedAt: string;
  readonly space: {
    readonly name: string;
    readonly memos: MemoMap;
    readonly parts: readonly ExportedPart[];
  };
}

export interface ImportedSpace {
  readonly id: string;
  readonly name: string;
  readonly parts: readonly Part[];
  readonly memos: MemoMap;
}

export type ParseSpaceExportResult =
  | { readonly ok: true; readonly space: ImportedSpace }
  | { readonly ok: false; readonly errors: readonly string[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeMemosForExport(memos: MemoMap): MemoMap {
  const result: Record<string, string> = {};
  const entries = Object.entries(memos)
    .filter(([ch, text]) => MEMO_CHANNEL_KEY_RE.test(ch) && typeof text === 'string' && text !== '')
    .sort(([a], [b]) => Number(a) - Number(b));
  for (const [ch, text] of entries) {
    result[ch] = text;
  }
  return result;
}

function stripPartIds(part: Part): ExportedPart {
  const cloned = structuredClone(part) as Record<string, unknown>;
  delete cloned.id;
  delete cloned.spaceId;
  return cloned as unknown as ExportedPart;
}

export function serializeSpaceExport(content: SpaceContent, exportedAt = new Date()): SpaceExportPayload {
  const safeName = content.name.trim() !== '' ? content.name : DEFAULT_SPACE_NAME;
  return {
    format: SPACE_EXPORT_FORMAT,
    version: SPACE_EXPORT_VERSION,
    exportedAt: exportedAt.toISOString(),
    space: {
      name: safeName,
      memos: sanitizeMemosForExport(content.memos),
      parts: orderedParts(content).map(stripPartIds),
    },
  };
}

export function exportSpaceJson(
  content: SpaceContent,
  options: { readonly pretty?: boolean; readonly exportedAt?: Date } = {},
): string {
  const payload = serializeSpaceExport(content, options.exportedAt);
  return JSON.stringify(payload, null, options.pretty ? 2 : undefined);
}

function concatUint8Arrays(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

class ImportSizeError extends Error {}

async function readStreamBytes(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes?: number,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (maxBytes !== undefined && total > maxBytes) {
      void reader.cancel().catch(() => undefined);
      throw new ImportSizeError(`展開後のデータサイズが上限 (${Math.floor(maxBytes / (1024 * 1024))} MiB) を超えています。`);
    }
    chunks.push(new Uint8Array(value));
  }
  return concatUint8Arrays(chunks);
}

export async function encodeConfluxFile(
  content: SpaceContent,
  options: { readonly exportedAt?: Date } = {},
): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('このブラウザ環境では .conflux 圧縮に対応していません。');
  }
  const json = exportSpaceJson(content, { exportedAt: options.exportedAt });
  const encoded = new TextEncoder().encode(json);
  const stream = new CompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const [, compressed] = await Promise.all([
    (async () => {
      await writer.write(new Uint8Array(encoded));
      await writer.close();
    })(),
    readStreamBytes(reader),
  ]);
  return compressed;
}

export function defaultSpaceExportFilename(
  spaceName: string,
  extension: SpaceExportExtension,
  date = new Date(),
): string {
  const dateStr = date.toISOString().slice(0, 10);
  const sanitized = [...spaceName]
    .map((ch) => (ch.charCodeAt(0) < 0x20 || '<>:"/\\|?*'.includes(ch) ? '_' : ch))
    .join('');
  const cleaned = sanitized.replace(/^[.\s]+|[.\s]+$/g, '');
  const baseName = cleaned !== '' ? cleaned : 'Conflux_Space';
  return `${baseName}_${dateStr}${extension}`;
}

export async function downloadSpaceFile(
  content: SpaceContent,
  extension: SpaceExportExtension,
  options: { readonly filename?: string; readonly exportedAt?: Date } = {},
): Promise<void> {
  const { exportedAt = new Date(), filename = defaultSpaceExportFilename(content.name, extension, exportedAt) } = options;
  const blob = extension === CONFLUX_FILE_EXTENSION
    ? new Blob([new Uint8Array(await encodeConfluxFile(content, { exportedAt }))], { type: 'application/octet-stream' })
    : new Blob([exportSpaceJson(content, { exportedAt })], { type: 'application/json' });

  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function regenerateConnectRowIds(part: Part): Part {
  const rows = sortConnectRows(part.connects);
  if (rows.length === 0) return part;
  const used = new Set<string>();
  const connects: Record<string, ConnectRow> = {};
  for (const row of rows) {
    let nextRowId = randomId();
    while (used.has(nextRowId)) nextRowId = randomId();
    used.add(nextRowId);
    connects[nextRowId] = {
      type: row.type,
      channel: row.channel,
      label: row.label,
      order: row.order,
    };
  }
  return { ...part, connects };
}

function hasDuplicateOrders(parts: readonly Part[]): boolean {
  const seen = new Set<string>();
  for (const p of parts) {
    if (seen.has(p.order)) return true;
    seen.add(p.order);
  }
  return false;
}

export function parseSpaceExport(input: unknown): ParseSpaceExportResult {
  if (!isPlainObject(input)) {
    return { ok: false, errors: ['ファイルの中身がオブジェクト形式ではありません。'] };
  }
  if (input.format !== SPACE_EXPORT_FORMAT || input.version !== SPACE_EXPORT_VERSION) {
    return {
      ok: false,
      errors: [
        `サポートされていないファイル形式またはバージョンです (format=${String(input.format)}, version=${String(input.version)})。`,
      ],
    };
  }
  if (!isPlainObject(input.space)) {
    return { ok: false, errors: ['space フィールドがオブジェクト形式ではありません。'] };
  }

  const errors: string[] = [];
  const rawSpace = input.space;
  const newSpaceId = randomToken();

  const rawName = rawSpace.name;
  const nameParsed = spaceSchema.shape.name.safeParse(rawName);
  if (!nameParsed.success) {
    errors.push(typeof rawName === 'string' ? 'スペース名を入力してください。' : 'スペース名の形式が不正です。');
  } else if (nameParsed.data.length > 100) {
    errors.push('スペース名は 100 文字以内で指定してください。');
  }

  const memos: Record<string, string> = {};
  if (!isPlainObject(rawSpace.memos)) {
    errors.push('チャンネルメモ（space.memos）の形式が不正です。');
  } else {
    for (const [ch, text] of Object.entries(rawSpace.memos)) {
      if (!MEMO_CHANNEL_KEY_RE.test(ch)) {
        errors.push(`メモのチャンネル番号「${ch}」が不正です（1〜999 の整数文字列を指定してください）。`);
        continue;
      }
      if (typeof text !== 'string') {
        errors.push(`CH ${ch} のメモが文字列ではありません。`);
        continue;
      }
      if (text !== '') memos[ch] = text;
    }
  }

  if (!Array.isArray(rawSpace.parts)) {
    errors.push('パーツ一覧（space.parts）が配列ではありません。');
    return { ok: false, errors: errors.slice(0, MAX_IMPORT_ERRORS) };
  }

  const validParts: Part[] = [];
  const usedPartIds = new Set<string>();
  let totalErrors = errors.length;

  for (let i = 0; i < rawSpace.parts.length; i++) {
    const rawPart = rawSpace.parts[i];
    const indexLabel = `パーツ #${i + 1}`;
    if (!isPlainObject(rawPart)) {
      totalErrors += 1;
      if (errors.length < MAX_IMPORT_ERRORS) {
        errors.push(`${indexLabel}: オブジェクト形式ではありません。`);
      }
      continue;
    }

    const nameHint =
      typeof rawPart.name === 'string' && rawPart.name.trim() !== ''
        ? ` (${rawPart.name.trim()})`
        : '';

    let newPartId = randomId();
    while (usedPartIds.has(newPartId)) newPartId = randomId();
    usedPartIds.add(newPartId);

    const candidate = { ...rawPart, id: newPartId, spaceId: newSpaceId };
    const checked = checkPart(upgradeLegacyTimer(candidate));
    if (!checked.ok) {
      for (const issue of checked.issues) {
        totalErrors += 1;
        if (errors.length < MAX_IMPORT_ERRORS) {
          const message = /[\u3040-\u30ff\u3400-\u9fff]/.test(issue.message)
            ? issue.message
            : `${issue.path.join('.')} の形式が不正です。`;
          errors.push(`${indexLabel}${nameHint}: ${message}`);
        }
      }
      continue;
    }

    if (!isOrderKey(checked.part.order)) {
      totalErrors += 1;
      if (errors.length < MAX_IMPORT_ERRORS) {
        errors.push(`${indexLabel}${nameHint}: 並び順のキー ${JSON.stringify(checked.part.order)} が正しくありません。`);
      }
      continue;
    }

    validParts.push(regenerateConnectRowIds(checked.part));
  }

  if (errors.length > 0) {
    if (totalErrors > errors.length) {
      errors.push(`ほか ${totalErrors - errors.length} 件のエラーがあります。`);
    }
    return { ok: false, errors };
  }

  let finalParts = validParts;
  if (finalParts.length > 1 && hasDuplicateOrders(finalParts)) {
    const uniqueOrders = keysBetween(null, null, finalParts.length);
    finalParts = finalParts.map((p, idx) => ({ ...p, order: uniqueOrders[idx]! }));
  }

  return {
    ok: true,
    space: {
      id: newSpaceId,
      name: nameParsed.data!,
      parts: finalParts,
      memos,
    },
  };
}

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const [, decompressed] = await Promise.all([
    (async () => {
      await writer.write(new Uint8Array(bytes));
      await writer.close();
    })(),
    readStreamBytes(reader, MAX_IMPORT_JSON_BYTES),
  ]);
  return decompressed;
}

function parseJsonText(rawText: string): ParseSpaceExportResult {
  const withoutBom = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  let parsed: unknown;
  try {
    parsed = JSON.parse(withoutBom);
  } catch {
    return { ok: false, errors: ['JSON の解析に失敗しました。ファイル形式を確認してください。'] };
  }
  return parseSpaceExport(parsed);
}

export async function decodeSpaceFile(input: Uint8Array | ArrayBuffer | string): Promise<ParseSpaceExportResult> {
  if (typeof input === 'string') {
    const byteLength = new TextEncoder().encode(input).byteLength;
    if (byteLength > MAX_IMPORT_JSON_BYTES) {
      return {
        ok: false,
        errors: [
          `ファイルサイズが上限 (${Math.floor(MAX_IMPORT_JSON_BYTES / (1024 * 1024))} MiB) を超えています。`,
        ],
      };
    }
    return parseJsonText(input);
  }

  const bytes =
    input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);

  if (bytes.byteLength === 0) {
    return { ok: false, errors: ['ファイルが空です。'] };
  }

  let textBytes: Uint8Array;
  if (isGzipBytes(bytes)) {
    if (bytes.byteLength > MAX_IMPORT_COMPRESSED_BYTES) {
      return {
        ok: false,
        errors: [
          `圧縮ファイルサイズが上限 (${Math.floor(MAX_IMPORT_COMPRESSED_BYTES / (1024 * 1024))} MiB) を超えています。`,
        ],
      };
    }
    if (typeof DecompressionStream === 'undefined') {
      return { ok: false, errors: ['このブラウザ環境では .conflux の展開に対応していません。'] };
    }
    try {
      textBytes = await gunzipBytes(bytes);
    } catch (error) {
      return {
        ok: false,
        errors: [error instanceof ImportSizeError
          ? error.message
          : '圧縮ファイルの展開に失敗しました。ファイルが破損している可能性があります。'],
      };
    }
  } else {
    if (bytes.byteLength > MAX_IMPORT_JSON_BYTES) {
      return {
        ok: false,
        errors: [
          `ファイルサイズが上限 (${Math.floor(MAX_IMPORT_JSON_BYTES / (1024 * 1024))} MiB) を超えています。`,
        ],
      };
    }
    textBytes = bytes;
  }

  let jsonText: string;
  try {
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(textBytes);
  } catch {
    return { ok: false, errors: ['UTF-8 テキストとして読み込めませんでした。'] };
  }

  return parseJsonText(jsonText);
}

export async function readFileBytes(file: File): Promise<Uint8Array> {
  try {
    if (typeof file.arrayBuffer === 'function') {
      return new Uint8Array(await file.arrayBuffer());
    }
    return await new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) resolve(new Uint8Array(reader.result));
        else reject(new Error('ファイルの読み込みに失敗しました。'));
      };
      reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました。'));
      reader.readAsArrayBuffer(file);
    });
  } catch {
    throw new Error('ファイルの読み込みに失敗しました。');
  }
}

export async function importSpaceToGuest(store: GuestStore, imported: ImportedSpace): Promise<string> {
  const data = await store.load();
  const existingIds = new Set(data.spaces.map((s) => s.id));
  let spaceId = imported.id;
  let parts = imported.parts;
  if (existingIds.has(spaceId)) {
    while (existingIds.has(spaceId)) spaceId = randomToken();
    parts = imported.parts.map((p) => ({ ...p, spaceId }));
  }
  await store.saveAll({
    id: spaceId,
    name: imported.name,
    parts: new Map(parts.map((p) => [p.id, p])),
    memos: { ...imported.memos },
    trash: [],
    checks: {},
  });
  return spaceId;
}

export async function importSpaceToCloud(
  db: Firestore,
  auth: AuthState,
  imported: ImportedSpace,
): Promise<string> {
  assertCanCreateCloudSpace(auth);
  await importGuestSpace(db, auth, {
    id: imported.id,
    name: imported.name,
    parts: new Map(imported.parts.map((p) => [p.id, p])),
    memos: { ...imported.memos },
    trash: [],
    checks: {},
  });
  return imported.id;
}
