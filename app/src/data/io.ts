// スペースの入出力（P15）。
// 1つのスペース（スペース名、パーツ、メモ、タグ）をバージョン付き JSON 形式で書き出し、
// 圧縮形式（.conflux）および同形の素の JSON を P02 検証つきで読み込む。
// 読み込み時は常に ID を振り直して新しいスペースとして追加し、開いているスペースを置き換えない。
import type { Firestore } from 'firebase/firestore';
import type { TemplateDraft } from '@/templates/storage';
import { assertCanCreateCloudSpace, type AuthState } from './auth';
import { downloadBlob, safeFileBasename } from './browserFiles';
import type { GuestStore } from './guest/localStore';
import { importGuestSpace } from './guest/migrate';
import { randomToken, type SpaceContent } from './model';
import { exportSpaceJson, parseSpaceExport, type ImportedSpace, type ParseSpaceExportResult } from './spaceJson';
import { readStreamBytes, StreamSizeError } from './streamBytes';

export {
  SPACE_EXPORT_FORMAT, SPACE_EXPORT_VERSION, exportSpaceJson, parseSpaceExport, serializeSpaceExport,
  type ExportedPart, type ImportedSpace, type ParseSpaceExportResult, type SpaceExportPayload,
} from './spaceJson';
export { readFileBytes } from './browserFiles';

export const CONFLUX_FILE_EXTENSION = '.conflux' as const;
export const SPACE_EXPORT_EXTENSIONS = [CONFLUX_FILE_EXTENSION, '.json'] as const;
export type SpaceExportExtension = (typeof SPACE_EXPORT_EXTENSIONS)[number];
export const MAX_IMPORT_COMPRESSED_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORT_JSON_BYTES = 20 * 1024 * 1024;

export async function encodeConfluxFile(
  content: SpaceContent,
  options: { readonly exportedAt?: Date; readonly templates?: readonly TemplateDraft[] } = {},
): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('このブラウザ環境では .conflux 圧縮に対応していません。');
  }
  const json = exportSpaceJson(content, { exportedAt: options.exportedAt, templates: options.templates });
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
  const baseName = safeFileBasename(spaceName) || 'Conflux_Space';
  return `${baseName}_${dateStr}${extension}`;
}

export async function downloadSpaceFile(
  content: SpaceContent,
  extension: SpaceExportExtension,
  options: { readonly filename?: string; readonly exportedAt?: Date; readonly templates?: readonly TemplateDraft[] } = {},
): Promise<void> {
  const { exportedAt = new Date(), filename = defaultSpaceExportFilename(content.name, extension, exportedAt) } = options;
  const blob = extension === CONFLUX_FILE_EXTENSION
    ? new Blob([new Uint8Array(await encodeConfluxFile(content, { exportedAt, templates: options.templates }))], { type: 'application/octet-stream' })
    : new Blob([exportSpaceJson(content, { exportedAt, templates: options.templates })], { type: 'application/json' });

  downloadBlob(blob, filename);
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
        errors: [error instanceof StreamSizeError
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
