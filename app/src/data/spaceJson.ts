import { checkPart, sortConnectRows, spaceSchema, type ConnectRow, type Part } from '@/domain';
import { TEMPLATE_FILE_FORMAT } from '@/templates/fileFormat';
import { templateDraftSchema, type TemplateDraft } from '@/templates/storage';
import { DEFAULT_SPACE_NAME, orderedParts, randomId, randomToken, type MemoMap, type SpaceContent } from './model';
import { isOrderKey, keysBetween } from './orderKey';

export const SPACE_EXPORT_FORMAT = 'conflux-space' as const;
export const SPACE_EXPORT_VERSION = 1 as const;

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
    readonly templates?: readonly TemplateDraft[];
  };
}

export interface ImportedSpace {
  readonly id: string;
  readonly name: string;
  readonly parts: readonly Part[];
  readonly memos: MemoMap;
  readonly templates?: readonly TemplateDraft[];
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

export function serializeSpaceExport(content: SpaceContent, exportedAt = new Date(), templates: readonly TemplateDraft[] = []): SpaceExportPayload {
  const safeName = content.name.trim() !== '' ? content.name : DEFAULT_SPACE_NAME;
  return {
    format: SPACE_EXPORT_FORMAT,
    version: SPACE_EXPORT_VERSION,
    exportedAt: exportedAt.toISOString(),
    space: {
      name: safeName,
      memos: sanitizeMemosForExport(content.memos),
      parts: orderedParts(content).map(stripPartIds),
      templates: templates.map((template) => templateDraftSchema.parse(template)),
    },
  };
}

export function exportSpaceJson(
  content: SpaceContent,
  options: { readonly pretty?: boolean; readonly exportedAt?: Date; readonly templates?: readonly TemplateDraft[] } = {},
): string {
  const payload = serializeSpaceExport(content, options.exportedAt, options.templates);
  return JSON.stringify(payload, null, options.pretty ? 2 : undefined);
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
  if (input.format === TEMPLATE_FILE_FORMAT) {
    return { ok: false, errors: ['これはテンプレートファイルです。テンプレートパネルから読み込んでください。'] };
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
  const parsedTemplates = templateDraftSchema.array().safeParse(rawSpace.templates === undefined ? [] : rawSpace.templates);
  if (!parsedTemplates.success) errors.push('共有テンプレートの形式が不正です。');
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
    const checked = checkPart(candidate);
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
      templates: parsedTemplates.success ? parsedTemplates.data : [],
    },
  };
}
