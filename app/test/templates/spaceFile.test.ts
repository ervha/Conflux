import { describe, expect, it } from 'vitest';
import { decodeSpaceFile, encodeConfluxFile, serializeSpaceExport } from '@/data';
import { LocalPreviewBackend } from '@/backend';
import { extractTemplate } from '@/templates/template';
import { makeTestPart } from '../data/helpers';

const part = makeTestPart(0);
const template = { name: '共有', description: '', tags: [], template: extractTemplate([part], new Set([part.id]), new Map()) };
const content = { name: 'スペース', parts: new Map([[part.id, part]]), memos: {} };

describe('スペースファイルの共有テンプレート', () => {
  it('圧縮ファイルからゲストスペースに復元し、再度読み出せる', async () => {
    const bytes = await encodeConfluxFile(content, { templates: [template] });
    const parsed = await decodeSpaceFile(bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    const id = await backend.importSpace(parsed.space);
    const opened = await backend.openSpace(id);
    expect(await opened.sharedTemplates?.list()).toMatchObject([template]);
    await backend.dispose();
  });

  it('共有テンプレートを含むゲストスペースをログイン時に移行する', async () => {
    const parsed = await decodeSpaceFile(JSON.stringify(serializeSpaceExport(content, new Date(), [template])));
    if (!parsed.ok) throw new Error('ファイルを読み込めません');
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    const id = await backend.importSpace(parsed.space);
    await backend.signInWithGoogle();
    expect((await backend.planLoginMigration()).candidates.map((entry) => entry.id)).toContain(id);
    await backend.executeLoginMigration('import');
    const opened = await backend.openSpace(id);
    expect(await opened.sharedTemplates?.list()).toMatchObject([template]);
    await backend.dispose();
  });

  it('旧ファイルを読み込み、不正なテンプレートを拒否する', async () => {
    const payload = serializeSpaceExport(content);
    const oldSpace = { name: payload.space.name, parts: payload.space.parts, memos: payload.space.memos };
    expect((await decodeSpaceFile(JSON.stringify({ ...payload, space: oldSpace }))).ok).toBe(true);
    const invalid = { ...payload, space: { ...payload.space, templates: [{ ...template, template: { ...template.template, parts: Array(101).fill(template.template.parts[0]) } }] } };
    expect((await decodeSpaceFile(JSON.stringify(invalid))).ok).toBe(false);
    const tooLarge = { ...payload, space: { ...payload.space, templates: [{ ...template, template: { ...template.template, memos: { '1': 'a'.repeat(256 * 1024) } } }] } };
    expect((await decodeSpaceFile(JSON.stringify(tooLarge))).ok).toBe(false);
  });
});
