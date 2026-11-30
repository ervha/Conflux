import type { MutableKeyValueStore } from '@/data/guest/localStore';
import { savedTemplateSchema, templateDraftSchema, templateIdSchema, type TemplateStorage } from './storage';

export function createLocalTemplateStorage(
  kv: MutableKeyValueStore,
  scope: string,
  uid: string | null,
  now = Date.now,
): TemplateStorage {
  const prefix = `template/${scope}/`;
  const keyFor = (id: string) => prefix + templateIdSchema.parse(id);

  const read = async (id: string) => {
    const raw = await kv.get(keyFor(id));
    return raw === undefined ? null : savedTemplateSchema.parse({ ...JSON.parse(raw), id });
  };

  return {
    load: read,
    async list() {
      const keys = (await kv.keys()).filter((key) => key.startsWith(prefix)).sort();
      const entries = await Promise.all(keys.map((key) => read(key.slice(prefix.length))));
      return entries.filter((entry) => entry !== null);
    },
    async save(draft, id) {
      const data = templateDraftSchema.parse(draft);
      const key = id ?? crypto.randomUUID();
      const updatedAt = now();
      await kv.mutate(keyFor(key), (raw) => {
        if (id === undefined) {
          return JSON.stringify({ ...data, createdBy: uid, createdAt: updatedAt, updatedBy: uid, updatedAt });
        }
        if (raw === undefined) throw new Error('テンプレートが見つかりません。');
        const { createdBy, createdAt } = savedTemplateSchema.parse({ ...JSON.parse(raw), id });
        return JSON.stringify({ ...data, createdBy, createdAt, updatedBy: uid, updatedAt });
      });
      return key;
    },
    delete: async (id) => kv.delete(keyFor(id)),
  };
}
