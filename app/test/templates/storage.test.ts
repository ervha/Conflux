import { describe, expect, it } from 'vitest';
import { LocalPreviewBackend } from '@/backend/localPreviewBackend';
import { MemoryStore } from '@/data/guest/localStore';
import { createLocalTemplateStorage } from '@/templates/localStorage';
import { templateSchema } from '@/templates/schema';
import { makeTestPart } from '../data/helpers';

const template = templateSchema.parse({ parts: [makeTestPart(0, { channel: 1 })], memos: { '1': '連動' } });
const draft = { name: 'ひな形', description: '配置と配線', tags: ['スイッチ'], template };

describe('端末内のテンプレート保存', () => {
  it('開き直しても読み出せる。更新で作成情報を保ち、削除後は再作成しない', async () => {
    const kv = new MemoryStore();
    const store = createLocalTemplateStorage(kv, 'personal/guest', null, () => 100);
    const id = await store.save(draft);
    const reopened = createLocalTemplateStorage(kv, 'personal/guest', null, () => 200);
    expect(await reopened.load(id)).toEqual({
      ...draft, id, createdAt: 100, updatedAt: 100, createdBy: null, updatedBy: null,
    });
    const updated = { ...draft, name: '更新したひな形', description: '', tags: [] };
    expect(await reopened.save(updated, id)).toBe(id);
    expect(await store.list()).toEqual([{
      ...updated, id, createdAt: 100, updatedAt: 200, createdBy: null, updatedBy: null,
    }]);
    await store.delete(id);
    await expect(reopened.save(updated, id)).rejects.toThrow('テンプレートが見つかりません');
    expect(await reopened.load(id)).toBeNull();
    expect(await reopened.list()).toEqual([]);
  });

  it('不正なテンプレートで保存済みのデータを上書きしない', async () => {
    const store = createLocalTemplateStorage(new MemoryStore(), 'personal/guest', null);
    const id = await store.save(draft);
    await expect(store.save({ ...draft, template: { parts: [], memos: {} } }, id)).rejects.toThrow();
    expect(await store.load(id)).toMatchObject(draft);
    await expect(store.load('../example')).rejects.toThrow();
  });

  it('プレビューは個人の保存先を切り替え、共有テンプレートの閲覧者と削除を扱う', async () => {
    const backend = new LocalPreviewBackend();
    const guestId = await backend.personalTemplates().save(draft);
    const localSpace = await backend.createSpace('端末内');
    const guestContext = await backend.openSpace(localSpace);
    expect(await guestContext.sharedTemplates?.list()).toEqual([]);
    await guestContext.handle.ready;
    guestContext.handle.close();

    backend.setPreviewAuthKind('google');
    expect(await backend.personalTemplates().list()).toEqual([]);
    const spaceId = await backend.createSpace('共有');
    const owner = await backend.openSpace(spaceId);
    if (!owner.sharedTemplates) throw new Error('共有ストレージが開けませんでした。');
    const id = await owner.sharedTemplates.save(draft);
    backend.setPreviewRoleOverride('viewer');
    expect(await owner.sharedTemplates.load(id)).toMatchObject(draft);
    await expect(owner.sharedTemplates.save(draft, id)).rejects.toThrow();
    await expect(owner.sharedTemplates.delete(id)).rejects.toThrow();

    backend.setPreviewRoleOverride('owner');
    await owner.handle.ready;
    owner.handle.close();
    await backend.deleteSpace(spaceId);
    await expect(owner.sharedTemplates.list()).rejects.toThrow();
    backend.setPreviewAuthKind('guest');
    expect(await backend.personalTemplates().load(guestId)).toMatchObject(draft);
    await backend.dispose();
  });
});
