import { describe, expect, it } from 'vitest';
import { MemoryStore } from '@/data';
import { LocalPreviewBackend } from '@/backend';
import { createLocalTemplateStorage } from '@/templates/localStorage';
import { migrateTemplate, templateMigrationCandidates } from '@/templates/migration';
import { extractTemplate } from '@/templates/template';
import { makeTestPart } from '../data/helpers';

const part = makeTestPart(0);
const draft = { name: '同じ名前', description: '', tags: [], template: extractTemplate([part], new Set([part.id]), new Map()) };

describe('テンプレートの移行', () => {
  it('同名を上書きせずコピーし、再実行しても重複せずに確認後に削除する', async () => {
    const local = createLocalTemplateStorage(new MemoryStore(), 'personal/guest', null);
    const cloud = createLocalTemplateStorage(new MemoryStore(), 'personal/user/u', 'u');
    await local.save(draft);
    await cloud.save({ ...draft, description: '既存' });
    const [candidate] = await templateMigrationCandidates([{ scope: 'personal/guest', storage: local }], cloud);
    expect(candidate?.sameName).toBe(true);
    if (!candidate) throw new Error('候補がありません');
    expect(await migrateTemplate(local, cloud, candidate, 'keep_copy')).toBe(true);
    expect(await local.list()).toHaveLength(1);
    expect(await migrateTemplate(local, cloud, candidate, 'import')).toBe(true);
    expect(await local.list()).toHaveLength(0);
    expect(await cloud.list()).toHaveLength(2);
    expect((await cloud.list()).map((entry) => entry.description).sort()).toEqual(['', '既存']);
  });

  it('スペースがなくてもゲストの個人用テンプレートが移行候補になる', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    await backend.personalTemplates().save(draft);
    await backend.signInWithGoogle();
    const plan = await backend.planLoginMigration();
    expect(plan.candidates).toHaveLength(0);
    expect(plan.templates).toHaveLength(1);
    await backend.executeLoginMigration('import');
    expect(await backend.personalTemplates().list()).toMatchObject([draft]);
    await backend.dispose();
  });

  it('匿名認証から別アカウントへの切り替えでも端末内の候補を移行する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'anonymous', simulateAlreadyInUse: true });
    await backend.personalTemplates().save(draft);
    const link = await backend.linkAnonymousWithGoogle();
    expect(link?.status).toBe('already-in-use');
    await backend.completeAlreadyInUseSignIn();
    const plan = await backend.planLoginMigration();
    expect(plan.templates).toHaveLength(1);
    await backend.executeLoginMigration('import');
    expect(await backend.personalTemplates().list()).toMatchObject([draft]);
    expect((await backend.planLoginMigration()).templates).toHaveLength(0);
    await backend.dispose();
  });

  it('候補の取得後に更新された端末内データを削除しない', async () => {
    const local = createLocalTemplateStorage(new MemoryStore(), 'personal/guest', null);
    const cloud = createLocalTemplateStorage(new MemoryStore(), 'personal/user/u', 'u');
    const id = await local.save(draft);
    const [candidate] = await templateMigrationCandidates([{ scope: 'personal/guest', storage: local }], cloud);
    if (!candidate) throw new Error('候補がありません');
    await local.save({ ...draft, description: '移行中の更新' }, id);
    expect(await migrateTemplate(local, cloud, candidate, 'import')).toBe(false);
    expect(await local.load(id)).toMatchObject({ description: '移行中の更新' });
    const [updated] = await templateMigrationCandidates([{ scope: 'personal/guest', storage: local }], cloud);
    if (!updated) throw new Error('候補がありません');
    expect(await migrateTemplate(local, cloud, updated, 'import')).toBe(true);
    expect(await local.load(id)).toBeNull();
    expect((await cloud.list()).map((entry) => entry.description).sort()).toEqual(['', '移行中の更新']);
  });

  it('取り込まない選択ではデータを変更しない', async () => {
    const local = createLocalTemplateStorage(new MemoryStore(), 'personal/guest', null);
    const cloud = createLocalTemplateStorage(new MemoryStore(), 'personal/user/u', 'u');
    await local.save(draft);
    const [candidate] = await templateMigrationCandidates([{ scope: 'personal/guest', storage: local }], cloud);
    if (!candidate) throw new Error('候補がありません');
    expect(await migrateTemplate(local, cloud, candidate, 'skip')).toBe(false);
    expect(await local.list()).toHaveLength(1);
    expect(await cloud.list()).toHaveLength(0);
  });
});
