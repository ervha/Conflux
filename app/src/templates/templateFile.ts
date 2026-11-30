import { z } from 'zod';
import { downloadBlob, readFileBytes, safeFileBasename } from '@/data/browserFiles';
import { TEMPLATE_FILE_FORMAT } from './fileFormat';
import { MAX_TEMPLATE_NAME_LENGTH, templateDraftSchema, type TemplateDraft } from './storage';

const VERSION = 1;
const NOT_TEMPLATE_FILE = 'テンプレートファイルではありません。';
const headerSchema = z.object({ format: z.literal(TEMPLATE_FILE_FORMAT), version: z.unknown().optional() });
const payloadSchema = z.looseObject({}).transform(({ name, description, tags, parts, memos }) => ({
  name, description, tags, template: { parts, memos },
})).pipe(templateDraftSchema);
const fileSchema = z.object({
  exportedAt: z.iso.datetime({ offset: true, error: '書き出し日時の形式が不正です。' }),
  template: payloadSchema,
});

export function exportTemplateJson(draft: TemplateDraft, exportedAt = new Date()): string {
  const { name, description, tags, template } = draft;
  return JSON.stringify({
    format: TEMPLATE_FILE_FORMAT,
    version: VERSION,
    exportedAt: exportedAt.toISOString(),
    template: { name, description, tags, parts: template.parts, memos: template.memos },
  }, null, 2);
}

export function downloadTemplateFile(draft: TemplateDraft): void {
  const filename = `${safeFileBasename(draft.name) || 'Conflux_Template'}.conflux-template.json`;
  downloadBlob(new Blob([exportTemplateJson(draft)], { type: 'application/json' }), filename);
}

export async function readTemplateFile(file: File): Promise<TemplateDraft> {
  const bytes = await readFileBytes(file);
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(NOT_TEMPLATE_FILE);
  }
  const header = headerSchema.safeParse(input);
  if (!header.success) throw new Error(NOT_TEMPLATE_FILE);
  if (header.data.version !== VERSION) {
    throw new Error('このテンプレートファイルのバージョンには対応していません。');
  }
  return fileSchema.parse(input).template;
}

export function importedTemplateName(name: string, entries: readonly Pick<TemplateDraft, 'name'>[]): string {
  const names = new Set(entries.map((entry) => entry.name));
  let candidate = name;
  for (let index = 2; names.has(candidate); index++) {
    const suffix = ` (${index})`;
    const base = name.slice(0, MAX_TEMPLATE_NAME_LENGTH - suffix.length);
    candidate = base.replace(/[\uD800-\uDBFF]$/u, '') + suffix;
  }
  return candidate;
}
