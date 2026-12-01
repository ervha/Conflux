import { z } from 'zod';
import { templateSchema } from './schema';

export const MAX_TEMPLATE_NAME_LENGTH = 200;

export const templateDraftSchema = z.object({
  name: z.string().min(1).max(MAX_TEMPLATE_NAME_LENGTH),
  description: z.string().max(2000),
  tags: z.array(z.string().min(1).max(200)).max(50),
  template: templateSchema,
});

export const templateIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

export const savedTemplateSchema = templateDraftSchema.extend({
  id: templateIdSchema,
  createdBy: z.string().nullable(),
  createdAt: z.number().finite(),
  updatedBy: z.string().nullable(),
  updatedAt: z.number().finite(),
});

export type TemplateDraft = z.infer<typeof templateDraftSchema>;
export type SavedTemplate = z.infer<typeof savedTemplateSchema>;

export interface TemplateStorage {
  load(id: string): Promise<SavedTemplate | null>;
  list(): Promise<readonly SavedTemplate[]>;
  /** id を省略すると新規作成し、指定すると既存のテンプレートを更新する。 */
  save(draft: TemplateDraft, id?: string): Promise<string>;
  delete(id: string): Promise<void>;
  subscribe?(onUpdate: (templates: readonly SavedTemplate[]) => void, onError: (error: unknown) => void): () => void;
}

export interface MigrationTemplateStorage extends TemplateStorage {
  listConfirmed(): Promise<readonly SavedTemplate[]>;
  importIfMissing(draft: TemplateDraft, id: string): Promise<void>;
  loadConfirmed(id: string): Promise<SavedTemplate | null>;
}

export interface LocalMigrationTemplateStorage extends MigrationTemplateStorage {
  deleteIfUnchanged(entry: SavedTemplate): Promise<boolean>;
}
