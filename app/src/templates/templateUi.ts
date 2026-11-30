import { ZodError } from 'zod';
import { foldKanaVariants, normalizeSearchText } from '@/search/searchText';
import type { SavedTemplate, TemplateDraft } from './storage';

export type TemplateMetadata = Omit<TemplateDraft, 'template'>;

export type TemplateScope = 'personal' | 'shared';

export type TemplateDialogRequest =
  | { kind: 'create'; scope: TemplateScope; draft: TemplateDraft }
  | { kind: 'edit'; scope: TemplateScope; entry: SavedTemplate }
  | { kind: 'delete'; scope: TemplateScope; entry: SavedTemplate }
  | { kind: 'overwrite'; scope: TemplateScope; entry: SavedTemplate; template: TemplateDraft['template'] };

export const TEMPLATE_SCOPE_LABEL = { personal: '個人', shared: '共有' };
export const TEMPLATE_READ_ONLY = '閲覧専用のスペースでは、適用・上書き保存・編集・削除はできません。';

export function filterTemplates(entries: readonly SavedTemplate[], query: string) {
  const words = normalizeSearchText(query).trim().split(/\s+/).filter(Boolean)
    .map((text) => ({ text, folded: foldKanaVariants(text) }));
  return entries.filter(({ name, description, tags }) => {
    if (words.length === 0) return true;
    const fields = [name, description, ...tags].map(normalizeSearchText);
    const foldedFields = fields.map(foldKanaVariants);
    return words.every(({ text, folded }) =>
      fields.some((field) => field.includes(text))
      || (folded !== '' && foldedFields.some((field) => field.includes(folded))),
    );
  }).sort((left, right) => right.updatedAt - left.updatedAt || left.name.localeCompare(right.name, 'ja'));
}

export function templateErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ZodError) {
    return error.issues.map((issue) => issue.message).join(' ');
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    if (error.code === 'permission-denied') return 'この保存先を操作する権限がありません。';
    if (error.code === 'not-found') return 'テンプレートが見つかりません。';
  }
  return error instanceof Error ? error.message : fallback;
}

export function templateDraft({ name, description, tags, template }: TemplateDraft): TemplateDraft {
  return { name, description, tags, template };
}
