import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactFlowInstance } from '@xyflow/react';
import type { PartFlowNode, WireFlowEdge } from '@/board/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardWorkspace } from '@/board';
import {
  GuestStore,
  LocalDiffHistoryStore,
  MemoryStore,
  createGuestCheckStorage,
  decodeSpaceFile,
  exportSpaceJson,
  readFileBytes,
  openGuestSpace,
  type Role,
} from '@/data';
import { CUBE_TYPES, CubeType, checkPart, createPart } from '@/domain';
import { PROPAGATION_ROUND_MS } from '@/engine';
import { buildPresetSeed, type PresetId } from '@/preview/presets';
import { wrapHandleWithRole } from '@/preview/roleOverrideHandle';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { createLocalTemplateStorage } from '@/templates/localStorage';
import type { VersionMetadata, VersionStorage } from '@/versions/storage';
import { templateSchema } from '@/templates/schema';
import { makeTestPart } from '../data/helpers';

async function openPreviewSession(
  preset: PresetId,
  role: Role,
  existingKv?: MemoryStore,
  seed = buildPresetSeed(preset),
) {
  const kv = existingKv ?? new MemoryStore();
  const store = new GuestStore(kv);
  await store.load();
  if (!existingKv) {
    await store.saveAll({
      id: seed.spaceId,
      name: seed.name,
      parts: new Map(seed.parts.map((p) => [p.id, p])),
      memos: seed.memos,
      trash: [],
      checks: seed.checks,
    });
  }
  const handle = wrapHandleWithRole(openGuestSpace(store, seed.spaceId), role);
  const historyStorage = new LocalDiffHistoryStore(kv);
  await useSpaceStore.getState().openSession(handle, {
    queuePolicy: { delayMs: 0 },
    historyStorage,
  });
  await useChecklistStore.getState().openChecklist(seed.spaceId, createGuestCheckStorage(store, seed.spaceId), {
    canEdit: () => useSpaceStore.getState().canEdit,
    policy: { delayMs: 0 },
  });
  return kv;
}

function mockTemplateStorage(uid: string) {
  let time = 0;
  const storage = createLocalTemplateStorage(new MemoryStore(), 'test', uid, () => ++time);
  return { load: vi.fn(storage.load), list: vi.fn(storage.list), save: vi.fn(storage.save), delete: vi.fn(storage.delete) };
}

const fixtureTemplate = templateSchema.parse({
  parts: [
    { ...makeTestPart(0, { channel: 1 }), x: 0, y: 0 },
    { ...makeTestPart(1, { channel: 1 }), x: 320, y: 0 },
  ],
  memos: {},
});

const templateFilePayload = {
  name: '配線のひな形',
  description: '仕掛けの配置と配線',
  tags: ['配線'],
  parts: fixtureTemplate.parts,
  memos: { '1': '連動' },
};
const templateFileEnvelope = {
  format: 'conflux-template',
  version: 1,
  exportedAt: '2026-12-01T00:00:00.000Z',
  template: templateFilePayload,
};

function chooseTemplateFile(file: File) {
  fireEvent.change(templatePanel().getByLabelText('テンプレートファイルを選択'), { target: { files: [file] } });
}

function jsonFile(input: unknown) {
  return new File([JSON.stringify(input)], 'template.conflux-template.json', { type: 'application/json' });
}

function templatePanel() {
  return within(screen.getByRole('region', { name: 'テンプレート' }));
}

function selectTemplateTab(name: string) {
  fireEvent.mouseDown(templatePanel().getByRole('tab', { name }), { button: 0 });
}

describe('BoardWorkspace (P06)', () => {
  let measureNodes = false;
  let restoreClientRects: (() => void) | undefined;

  beforeEach(() => {
    // React Flow 13 の onlyRenderVisibleElements が jsdom でもキャンバス幅高を 0 扱いしないよう寸法を与える。
    const origOffsetW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const origOffsetH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this.classList.contains('react-flow')) return 1280;
        if (measureNodes && this.classList.contains('react-flow__node')) return Number.parseFloat(this.style.width);
        return origOffsetW?.get ? origOffsetW.get.call(this) : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        if (this.classList.contains('react-flow')) return 800;
        if (measureNodes && this.classList.contains('react-flow__node')) return Number.parseFloat(this.style.height);
        return origOffsetH?.get ? origOffsetH.get.call(this) : 0;
      },
    });
    restoreClientRects = () => {
      if (origOffsetW) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetW);
      if (origOffsetH) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origOffsetH);
    };

    useBoardStore.setState({
      focusedChannel: null,
      activeDrawer: 'none',
      highlighted: new Set(),
    });
  });

  afterEach(() => {
    measureNodes = false;
    restoreClientRects?.();
    restoreClientRects = undefined;
    useChecklistStore.getState().closeChecklist();
    useSpaceStore.getState().closeSession();
    useSpaceStore.getState().setAuth({ kind: 'guest' });
  });

  it.each<Role>(['owner', 'editor', 'viewer'])('名前つき版を表示し、最新の盤面へ戻れる（%s）', async (role) => {
    const seed = buildPresetSeed('showcase');
    const [part] = seed.parts;
    if (!part) throw new Error('テスト用のパーツがありません。');
    const guest = new GuestStore(new MemoryStore());
    await guest.load();
    await guest.saveAll({
      id: seed.spaceId,
      name: seed.name,
      parts: new Map([[part.id, part]]),
      memos: {},
      trash: [],
      checks: {},
    });
    const handle = openGuestSpace(guest, seed.spaceId);
    const savedPart = { ...part, name: '保存時のパーツ' };
    const saved: VersionMetadata = {
      id: 'saved',
      name: '保存した版',
      note: '配線の確認用',
      spaceName: seed.name,
      createdBy: 'participant-a',
      createdAt: 2,
      partCount: 1,
      memoCount: 0,
      channelCount: 0,
      snapshotVersion: 1,
      payloadEncoding: 'gzip',
      payloadBytes: 32,
    };
    const listeners = new Set<Parameters<VersionStorage['subscribe']>[0]>();
    const versions: VersionStorage = {
      spaceId: seed.spaceId,
      requireWriter: vi.fn().mockResolvedValue(undefined),
      list: vi.fn(),
      subscribe: (listener) => {
        listeners.add(listener);
        listener([{ ...saved, id: 'older', name: '前の版', createdBy: 'participant-b', createdAt: 1 }, saved]);
        return () => { listeners.delete(listener); };
      },
      loadPayload: vi.fn().mockResolvedValue({
        name: seed.name,
        parts: new Map([[part.id, savedPart]]),
        memos: {},
      }),
      create: vi.fn(),
      updateMeta: vi.fn(),
      delete: vi.fn(),
    };
    await useSpaceStore.getState().openSession({ ...wrapHandleWithRole(handle, role), source: 'cloud' }, { versions });
    await useChecklistStore.getState().openChecklist(seed.spaceId, createGuestCheckStorage(guest, seed.spaceId), {
      canEdit: () => useSpaceStore.getState().canEdit,
    });
    useSpaceStore.getState().setAuth(role === 'viewer'
      ? { kind: 'anonymous', uid: 'participant-a' }
      : { kind: 'email', uid: 'participant-a', email: null, emailVerified: true });
    const duplicate = vi.fn().mockResolvedValue(undefined);
    render(<BoardWorkspace personalTemplates={mockTemplateStorage('test')} onDuplicateVersion={duplicate} />);

    fireEvent.click(screen.getByRole('button', { name: '編集履歴' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: '名前つき版' }), { button: 0 });
    const list = within(screen.getByRole('tabpanel', { name: '名前つき版' }));
    const [latest, older] = list.getAllByRole('listitem');
    if (!latest || !older) throw new Error('名前つき版の行がそろっていません。');
    expect(within(latest).getByRole('heading')).toHaveTextContent(saved.name);
    expect(within(latest).getByText(saved.note ?? '')).toBeVisible();
    expect(within(latest).getByText('保存者 自分')).toBeVisible();
    expect(within(older).getByRole('heading')).toHaveTextContent('前の版');
    expect(Boolean(within(latest).queryByRole('button', { name: '削除' }))).toBe(role !== 'viewer');
    expect(Boolean(within(older).queryByRole('button', { name: '削除' }))).toBe(role === 'owner');
    if (role === 'owner') {
      fireEvent.click(list.getByRole('button', { name: '現在の盤面を版として保存' }));
      const saveDialog = within(screen.getByRole('dialog', { name: '名前つき版を保存' }));
      expect(saveDialog.getByRole('button', { name: '保存' })).toBeDisabled();
      fireEvent.change(saveDialog.getByLabelText('版名（必須）'), { target: { value: '新しい版' } });
      fireEvent.change(saveDialog.getByLabelText('メモ（任意）'), { target: { value: '確認用' } });
      fireEvent.click(saveDialog.getByRole('button', { name: '保存' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(versions.create).toHaveBeenCalledWith(
        { name: '新しい版', note: '確認用' },
        expect.objectContaining({ parts: new Map([[part.id, part]]) }),
      );
    }

    act(() => {
      for (const listener of listeners) listener([{ ...saved, note: '更新されたメモ' }]);
    });
    expect(list.queryByText('前の版')).not.toBeInTheDocument();
    expect(list.getByText('更新されたメモ')).toBeVisible();

    fireEvent.click(list.getByRole('button', { name: 'プレビュー' }));
    await screen.findByRole('region', { name: '版のプレビュー' });
    expect(listeners.size).toBe(0);
    const banner = within(screen.getByRole('region', { name: '版のプレビュー' }));
    expect(banner.getByText('保存した版')).toBeVisible();
    expect(banner.getByText('読み取り専用')).toBeVisible();
    expect(banner.getByRole('button', { name: '書き出し' })).toBeEnabled();
    if (role === 'viewer') {
      expect(banner.queryByRole('button', { name: '復元' })).not.toBeInTheDocument();
      expect(banner.queryByRole('button', { name: '別スペースで開く' })).not.toBeInTheDocument();
    } else {
      fireEvent.click(banner.getByRole('button', { name: '別スペースで開く' }));
      await waitFor(() => expect(duplicate).toHaveBeenCalledWith(expect.objectContaining({
        content: expect.objectContaining({ parts: new Map([[part.id, savedPart]]) }),
      })));
      fireEvent.click(banner.getByRole('button', { name: '復元' }));
      const dialog = within(await screen.findByRole('dialog', { name: '名前つき版を復元' }));
      expect(dialog.getByText('パーツの追加 0 件、変更 1 件、ごみ箱へ移動 0 件')).toBeVisible();
      fireEvent.click(dialog.getByRole('checkbox', { name: '復元前の盤面を版として保存する' }));
      expect(dialog.getByRole('button', { name: '復元' })).toBeDisabled();
      fireEvent.change(dialog.getByLabelText('版名（必須）'), { target: { value: '復元前' } });
      expect(dialog.getByRole('button', { name: '復元' })).toBeEnabled();
      fireEvent.click(dialog.getByRole('button', { name: 'キャンセル' }));
    }
    expect(banner.getByText(/変更 1件、削除 0件、メモ変更 0件/)).toBeVisible();
    expect(useBoardStore.getState().circuit.partById.get(part.id)?.name).toBe(savedPart.name);
    expect(versions.requireWriter).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'パーツを追加' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'テンプレート' })).not.toBeInTheDocument();

    act(() => useBoardStore.getState().selectPart(part.id));
    fireEvent.keyDown(window, { key: 'Delete' });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(useSpaceStore.getState().content.parts.get(part.id)?.name).toBe(part.name);
    expect(() => useSpaceStore.getState().dispatch({ type: 'deletePart', id: part.id })).toThrow('読み取り専用');
    expect(() => useChecklistStore.getState().toggle(part.id, 'row')).toThrow('閲覧専用');

    await act(() => handle.apply([
      { t: 'update', id: part.id, edits: [{ path: ['name'], value: '購読で届いたパーツ' }] },
      { t: 'memo', ch: '9', text: '購読で届いたメモ' },
    ]).done);
    expect(banner.getByText(/メモ変更 1件/)).toBeVisible();
    expect(useBoardStore.getState().circuit.partById.get(part.id)?.name).toBe(savedPart.name);

    fireEvent.click(banner.getByRole('button', { name: '現在の盤面に戻る' }));
    expect(screen.queryByRole('region', { name: '版のプレビュー' })).not.toBeInTheDocument();
    expect(useBoardStore.getState().circuit.partById.get(part.id)?.name).toBe('購読で届いたパーツ');
    expect(useSpaceStore.getState().canEdit).toBe(role !== 'viewer');

    if (role === 'owner') {
      fireEvent.click(screen.getByRole('button', { name: '編集履歴' }));
      fireEvent.mouseDown(screen.getByRole('tab', { name: '名前つき版' }), { button: 0 });
      const savedRow = screen.getByRole('heading', { name: saved.name }).closest('li');
      if (!savedRow) throw new Error('保存した版の行がありません。');
      fireEvent.click(within(savedRow).getByRole('button', { name: '復元' }));
      const restoreDialog = within(await screen.findByRole('dialog', { name: '名前つき版を復元' }));
      expect(restoreDialog.getByText('チャンネルメモの変更 1 件')).toBeVisible();
      fireEvent.click(restoreDialog.getByRole('checkbox', { name: '復元前の盤面を版として保存する' }));
      fireEvent.change(restoreDialog.getByLabelText('版名（必須）'), { target: { value: '復元前' } });
      fireEvent.click(restoreDialog.getByRole('button', { name: '復元' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(versions.create).toHaveBeenLastCalledWith(
        { name: '復元前', note: undefined },
        expect.objectContaining({ memos: { '9': '購読で届いたメモ' } }),
      );
      expect(useSpaceStore.getState().content.parts.get(part.id)?.name).toBe(savedPart.name);
    }
  });

  it('PC幅ではツールバーの外の右レールで補助パネルを切り替えられる', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    const toolbar = within(screen.getByRole('toolbar', { name: '盤面操作' }));
    const rail = screen.getByRole('group', { name: 'パネル切替' });
    expect(toolbar.queryByRole('group', { name: 'パネル切替' })).not.toBeInTheDocument();
    const buttons = within(rail).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      expect.stringMatching(/^診断/),
      'タイムライン',
      '編集履歴',
      'CH 一括変更',
      expect.stringMatching(/^配線チェック\d+\/\d+$/),
    ]);

    for (const button of buttons) {
      fireEvent.click(button);
      expect(within(rail).getAllByRole('button', { pressed: true })).toEqual([button]);
      const panel = screen.getByRole('complementary', { name: '補助パネル' });
      expect(panel.nextElementSibling).toBe(rail);
    }
    fireEvent.click(within(rail).getByRole('button', { name: /配線チェック/ }));
    expect(screen.queryByRole('complementary', { name: '補助パネル' })).not.toBeInTheDocument();
  });

  it('モバイル幅ではツールバーのパネル切替とその他の盤面操作を表示する', () => {
    const matchMedia = window.matchMedia;
    const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      ...matchMedia(query),
      matches: query === '(width < 768px)',
    }));
    try {
      render(<BoardWorkspace personalTemplates={mockTemplateStorage('guest')} />);

      const toolbar = within(screen.getByRole('toolbar', { name: '盤面操作' }));
      const controls = toolbar.getByRole('group', { name: 'パネル切替' });
      expect(screen.getAllByRole('group', { name: 'パネル切替' })).toEqual([controls]);
      expect(within(controls).getByRole('button', { name: /診断/ })).toBeVisible();
      expect(within(controls).getByRole('button', { name: /配線チェック/ })).toBeVisible();

      const menuButton = within(controls).getByRole('button', { name: 'その他の盤面操作' });
      fireEvent.keyDown(menuButton, { key: 'Enter' });
      expect(screen.getByRole('menuitemradio', { name: '全チャンネル表示', checked: true })).toBeVisible();
      expect(screen.getByRole('menuitem', { name: '自動整列' })).toBeVisible();
      expect(screen.getByRole('menuitem', { name: '元に戻す' })).toBeVisible();
      expect(screen.getByRole('menuitem', { name: 'やり直す' })).toBeVisible();
      fireEvent.click(screen.getByRole('menuitem', { name: 'テンプレート' }));
      expect(templatePanel().getByRole('heading', { name: 'テンプレート' })).toBeVisible();
    } finally {
      media.mockRestore();
    }
  });

  it('3つの入口から選択中のパーツで作成し、個人・共有間のコピーや更新・削除ができる', async () => {
    await openPreviewSession('showcase', 'owner');
    const personal = mockTemplateStorage('personal');
    const shared = mockTemplateStorage('shared');
    render(<BoardWorkspace personalTemplates={personal} sharedTemplates={shared} />);
    fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    const create = () => templatePanel().getByRole('button', { name: '選択中のパーツから作成' });
    expect(create()).toBeDisabled();
    expect(templatePanel().getByText('作成・上書き保存にはパーツの選択が必要です。')).toBeVisible();

    const first = await screen.findByTestId('rf__node-p-btn');
    const second = await screen.findByTestId('rf__node-p-rnd');
    fireEvent.click(first);
    fireEvent.click(create());
    let dialog = within(screen.getByRole('dialog', { name: 'テンプレートを作成' }));
    expect(dialog.getByRole('textbox', { name: '名前' })).toHaveValue('開始スイッチ');
    fireEvent.change(dialog.getByRole('textbox', { name: '説明' }), { target: { value: '起動用の配線' } });
    fireEvent.change(dialog.getByRole('textbox', { name: /タグ/ }), { target: { value: '開始\n配線' } });
    fireEvent.click(dialog.getByRole('button', { name: '作成' }));
    expect(await screen.findByRole('heading', { name: '開始スイッチ', level: 3 })).toBeVisible();
    const [original] = await personal.list();
    if (!original) throw new Error('テンプレートが作成されていません。');
    expect(original).toMatchObject({ description: '起動用の配線', tags: ['開始', '配線'] });

    fireEvent.click(screen.getByRole('button', { name: 'パーツ一覧' }));
    const list = within(screen.getByRole('region', { name: 'パーツ一覧' }));
    fireEvent.click(list.getByRole('checkbox', { name: 'ランダム分岐' }));
    fireEvent.click(list.getByRole('button', { name: '選択中のパーツから作成' }));
    dialog = within(screen.getByRole('dialog', { name: 'テンプレートを作成' }));
    fireEvent.click(dialog.getByRole('button', { name: 'キャンセル' }));
    fireEvent.click(screen.getByRole('button', { name: '盤面' }));
    fireEvent.contextMenu(second);
    fireEvent.click(screen.getByRole('menuitem', { name: '選択中のパーツから作成' }));
    dialog = within(screen.getByRole('dialog', { name: 'テンプレートを作成' }));
    fireEvent.click(dialog.getByRole('button', { name: 'キャンセル' }));

    fireEvent.click(templatePanel().getByRole('button', { name: '上書き保存' }));
    dialog = within(screen.getByRole('dialog', { name: 'テンプレートを上書き保存' }));
    expect(dialog.getByText(/「開始スイッチ」/)).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: '上書き保存' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const overwritten = await personal.load(original.id);
    expect(overwritten).toMatchObject({ id: original.id, createdAt: original.createdAt, createdBy: original.createdBy, updatedAt: 2 });
    expect(overwritten?.template.parts).toHaveLength(2);

    fireEvent.click(templatePanel().getByRole('button', { name: '編集' }));
    dialog = within(screen.getByRole('dialog', { name: 'テンプレートを編集' }));
    fireEvent.change(dialog.getByRole('textbox', { name: '名前' }), { target: { value: 'ＡＢＣ 回路' } });
    fireEvent.change(dialog.getByRole('textbox', { name: '説明' }), { target: { value: '分岐の確認' } });
    fireEvent.change(dialog.getByRole('textbox', { name: /タグ/ }), { target: { value: 'スイッチ\n試験' } });
    fireEvent.click(dialog.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('heading', { name: 'ＡＢＣ 回路' })).toBeVisible();
    expect(await personal.load(original.id)).toMatchObject({ template: overwritten?.template });

    const search = templatePanel().getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'abc 分岐 すいっち' } });
    expect(templatePanel().getByRole('heading', { name: 'ＡＢＣ 回路' })).toBeVisible();
    fireEvent.change(search, { target: { value: 'abc 分岐 不一致' } });
    expect(templatePanel().queryByRole('heading', { name: 'ＡＢＣ 回路' })).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });

    fireEvent.click(templatePanel().getByRole('button', { name: '共有へコピー' }));
    selectTemplateTab('共有');
    await templatePanel().findByRole('heading', { name: 'ＡＢＣ 回路' });
    const [copy] = await shared.list();
    expect(copy).toMatchObject({ createdBy: 'shared', template: overwritten?.template });
    expect(copy?.id).not.toBe(original.id);

    fireEvent.click(templatePanel().getByRole('button', { name: '削除' }));
    dialog = within(screen.getByRole('dialog', { name: 'テンプレートを削除' }));
    expect(dialog.getByText(/「ＡＢＣ 回路」/)).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: '削除' }));
    expect(await screen.findByText('テンプレートがありません。')).toBeVisible();
    expect(await personal.load(original.id)).toMatchObject({ name: 'ＡＢＣ 回路' });
  });

  it('書き出したファイルを選択中の保存先へ読み込み、重複名に連番を付ける', async () => {
    await openPreviewSession('showcase', 'owner');
    const personal = mockTemplateStorage('author');
    const shared = mockTemplateStorage('importer');
    const { name, description, tags, parts, memos } = templateFilePayload;
    const draft = { name, description, tags, template: { parts, memos } };
    const sourceId = await personal.save(draft);
    const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue('blob:test-template');
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = vi.fn();
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe(`${name}.conflux-template.json`);
    });
    try {
      render(<BoardWorkspace personalTemplates={personal} sharedTemplates={shared} />);
      fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
      fireEvent.click(await templatePanel().findByRole('button', { name: '書き出す' }));
      expect(templatePanel().getByText('テンプレートを書き出しました。')).toBeVisible();
      expect(click).toHaveBeenCalledOnce();
      const blob = createObjectURL.mock.calls[0]?.[0];
      if (!blob) throw new Error('書き出しファイルがありません。');
      const file = new File([blob], `${name}.conflux-template.json`);
      const bytes = await readFileBytes(file);
      expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual({
        ...templateFileEnvelope, exportedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
      });
      expect(await decodeSpaceFile(bytes)).toEqual({
        ok: false,
        errors: ['これはテンプレートファイルです。テンプレートパネルから読み込んでください。'],
      });

      selectTemplateTab('共有');
      for (const expected of [name, `${name} (2)`, `${name} (3)`]) {
        chooseTemplateFile(file);
        expect(await templatePanel().findByRole('heading', { name: expected })).toBeVisible();
      }
      expect(templatePanel().getByText('「共有」にテンプレートを読み込みました。')).toBeVisible();
      const imported = (await shared.list()).find((entry) => entry.name === `${name} (2)`);
      expect(imported).toMatchObject({ ...draft, name: `${name} (2)`, createdBy: 'importer', createdAt: 2 });
      expect(imported?.id).not.toBe(sourceId);
      expect(await personal.list()).toHaveLength(1);

      createObjectURL.mockImplementationOnce(() => { throw new Error('download failed'); });
      const importedEntry = within(templatePanel().getByRole('group', { name }));
      fireEvent.click(importedEntry.getByRole('button', { name: '書き出す' }));
      expect(templatePanel().getByRole('alert')).toHaveTextContent('テンプレートの書き出しに失敗しました。');
      expect(templatePanel().queryByText('テンプレートを書き出しました。')).not.toBeInTheDocument();
    } finally {
      click.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it.each([
    [() => new File([exportSpaceJson(useSpaceStore.getState().content)], 'space.json'), 'テンプレートファイルではありません'],
    [() => jsonFile({ ...templateFileEnvelope, version: 2 }), 'バージョンには対応していません'],
    [() => jsonFile({ ...templateFileEnvelope, template: { ...templateFilePayload, parts: Array(101).fill(fixtureTemplate.parts[0]) } }), '最大100個'],
    [() => jsonFile({ ...templateFileEnvelope, template: { ...templateFilePayload, memos: { '1': 'あ'.repeat(90_000) } } }), '256 KiB'],
    [() => jsonFile({ ...templateFileEnvelope, template: { ...templateFilePayload, parts: [...fixtureTemplate.parts, {}] } }), 'キューブ種別が不明です'],
  ])('不正なテンプレートファイルを登録しない（%#）', async (makeFile, message) => {
    await openPreviewSession('showcase', 'owner');
    const personal = mockTemplateStorage('owner');
    render(<BoardWorkspace personalTemplates={personal} />);
    fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    chooseTemplateFile(makeFile());
    expect(await templatePanel().findByRole('alert')).toHaveTextContent(message);
    expect(personal.save).not.toHaveBeenCalled();
    expect(await personal.list()).toEqual([]);
  });

  it('閲覧者には理由を表示し、共有から個人にコピーできる', async () => {
    await openPreviewSession('showcase', 'viewer');
    const personal = mockTemplateStorage('viewer');
    const shared = mockTemplateStorage('owner');
    const sourceId = await shared.save({ name: '共有の配線', description: '', tags: [], template: fixtureTemplate });
    render(<BoardWorkspace personalTemplates={personal} sharedTemplates={shared} />);
    fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    selectTemplateTab('共有');
    const entry = within(await templatePanel().findByRole('group', { name: '共有の配線' }));
    for (const name of ['配置する', '中央に適用', '上書き保存', '編集', '削除']) {
      expect(entry.getByRole('button', { name })).toBeDisabled();
    }
    expect(templatePanel().getByText(/閲覧専用のスペースでは/)).toBeVisible();
    expect(templatePanel().getByRole('button', { name: '読み込む' })).toBeDisabled();
    expect(entry.getByRole('button', { name: '書き出す' })).toBeEnabled();
    chooseTemplateFile(jsonFile(templateFileEnvelope));
    expect(shared.save).toHaveBeenCalledTimes(1);
    fireEvent.click(entry.getByRole('button', { name: '個人へコピー' }));
    selectTemplateTab('個人');
    expect(await templatePanel().findByRole('heading', { name: '共有の配線' })).toBeVisible();
    const [copy] = await personal.list();
    expect(copy).toMatchObject({ template: fixtureTemplate, createdBy: 'viewer' });
    expect(copy?.id).not.toBe(sourceId);
    expect(templatePanel().getByRole('button', { name: '読み込む' })).toBeEnabled();
    chooseTemplateFile(jsonFile(templateFileEnvelope));
    expect(await templatePanel().findByRole('heading', { name: templateFilePayload.name })).toBeVisible();
  });

  it('中心またはポインタ位置に適用し、追加したパーツだけを選択する', async () => {
    await openPreviewSession('showcase', 'owner');
    const personal = mockTemplateStorage('owner');
    await personal.save({ name: '古い配線', description: '', tags: [], template: fixtureTemplate });
    await personal.save({ name: '新しい配線', description: '', tags: [], template: fixtureTemplate });
    render(<BoardWorkspace personalTemplates={personal} />);
    const toggle = () => fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    toggle();
    expect(templatePanel().queryByRole('tab', { name: '共有' })).not.toBeInTheDocument();
    await templatePanel().findByRole('heading', { name: '新しい配線' });
    expect(templatePanel().getAllByRole('heading', { level: 3 }).map((item) => item.textContent)).toEqual(['新しい配線', '古い配線']);
    const entry = () => within(templatePanel().getByRole('group', { name: '新しい配線' }));
    const original = useSpaceStore.getState().content.parts;
    fireEvent.click(await screen.findByTestId('rf__node-p-btn'));
    fireEvent.click(entry().getByRole('button', { name: '中央に適用' }));
    const selected = () => useBoardStore.getState().nodes.filter((node) => node.selected).map((node) => node.id);
    expect(selected()).toHaveLength(2);
    expect(selected().every((id) => !original.has(id))).toBe(true);
    const beforePlacement = useSpaceStore.getState().content.parts;

    fireEvent.click(entry().getByRole('button', { name: '配置する' }));
    const place = () => screen.getByRole('button', { name: 'テンプレートの配置先を確定' });
    expect(place()).toHaveFocus();
    fireEvent.keyDown(place(), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'テンプレートの配置先を確定' })).not.toBeInTheDocument();
    expect(useSpaceStore.getState().content.parts).toBe(beforePlacement);

    toggle();
    await templatePanel().findByRole('heading', { name: '新しい配線' });
    fireEvent.click(entry().getByRole('button', { name: '配置する' }));
    fireEvent.pointerMove(place(), { clientX: 700, clientY: 450 });
    fireEvent.click(place(), { clientX: 700, clientY: 450, detail: 1 });
    expect(selected()).toHaveLength(2);
    expect(selected().every((id) => !beforePlacement.has(id))).toBe(true);
    expect(useSpaceStore.getState().content.parts.size).toBe(beforePlacement.size + 2);
  });

  it('保存先の権限エラーをダイアログに表示し、テンプレートを上書きしない', async () => {
    await openPreviewSession('showcase', 'owner');
    const personal = mockTemplateStorage('owner');
    const id = await personal.save({ name: '元の配線', description: '', tags: [], template: fixtureTemplate });
    const original = await personal.load(id);
    personal.save.mockRejectedValueOnce({ code: 'permission-denied' });
    render(<BoardWorkspace personalTemplates={personal} />);
    fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    fireEvent.click(await templatePanel().findByRole('button', { name: '編集' }));
    const dialog = within(screen.getByRole('dialog', { name: 'テンプレートを編集' }));
    fireEvent.change(dialog.getByRole('textbox', { name: '名前' }), { target: { value: '変更後' } });
    fireEvent.click(dialog.getByRole('button', { name: '保存' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('この保存先を操作する権限がありません。');
    expect(await personal.load(id)).toEqual(original);
  });

  it('空きチャンネルが足りないときは理由を表示し、盤面を変更しない', async () => {
    await openPreviewSession('showcase', 'owner');
    const template = templateSchema.parse({
      parts: Array.from({ length: 10 }, (_, index) => makeTestPart(index, {
        channel: index * 100 + 1, rowCount: index === 9 ? 99 : 100,
      })),
      memos: {},
    });
    const personal = mockTemplateStorage('owner');
    const id = await personal.save({ name: '空きチャンネルをすべて使う配線', description: '', tags: [], template });
    const before = useSpaceStore.getState().content;
    render(<BoardWorkspace personalTemplates={personal} />);
    fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    fireEvent.click(await templatePanel().findByRole('button', { name: '中央に適用' }));
    expect(templatePanel().getByRole('alert')).toHaveTextContent('空きチャンネルが足りません');
    expect(useSpaceStore.getState().content).toBe(before);
    expect(await personal.load(id)).toMatchObject({ template });
  });

  it.each([
    { size: 101, description: '', message: '最大100個' },
    { size: 1, description: 'あ'.repeat(90_000), message: '256 KiB' },
  ])('パーツ数または容量の上限を超える選択は保存しない（$message）', async ({ size, description, message }) => {
    const seed = buildPresetSeed('showcase');
    const parts = Array.from({ length: size }, (_, index) => ({
      ...makeTestPart(index, { rowCount: 0, spaceId: seed.spaceId }), description,
    }));
    await openPreviewSession('showcase', 'owner', undefined, { ...seed, parts });
    const personal = mockTemplateStorage('owner');
    render(<BoardWorkspace personalTemplates={personal} />);
    act(() => useBoardStore.getState().syncParts(parts, { selectIds: new Set(parts.map((part) => part.id)) }));
    fireEvent.click(screen.getByRole('button', { name: 'テンプレート' }));
    await templatePanel().findByText('テンプレートがありません。');
    fireEvent.click(templatePanel().getByRole('button', { name: '選択中のパーツから作成' }));
    expect(templatePanel().getByRole('alert')).toHaveTextContent(message);
    expect(personal.save).not.toHaveBeenCalled();
  });

  it('一覧で選択、検索、絞り込みを行い、同じ選択に対して一括操作できる', async () => {
    await openPreviewSession('showcase', 'owner');
    const { container } = render(<BoardWorkspace />);

    const toggleView = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    toggleView('パーツ一覧');
    const list = within(screen.getByRole('region', { name: 'パーツ一覧' }));
    const first = () => list.getByRole('checkbox', { name: '開始スイッチ' });
    const second = () => list.getByRole('checkbox', { name: 'ランダム分岐' });
    expect(list.getAllByRole('checkbox')).toHaveLength(20);
    fireEvent.click(first());
    fireEvent.click(list.getByRole('button', { name: 'パーツを編集' }));
    const editor = await screen.findByRole('dialog');
    fireEvent.click(within(editor).getByRole('button', { name: 'キャンセル' }));

    fireEvent.click(second());
    toggleView('盤面');
    expect(container.querySelector('.react-flow__node[data-id="p-btn"]')).toHaveClass('selected');
    expect(container.querySelector('.react-flow__node[data-id="p-rnd"]')).toHaveClass('selected');
    toggleView('パーツ一覧');
    const reopened = within(screen.getByRole('region', { name: 'パーツ一覧' }));
    expect(reopened.getByRole('checkbox', { name: '開始スイッチ' })).toBeChecked();
    expect(reopened.getByRole('checkbox', { name: 'ランダム分岐' })).toBeChecked();

    const tagInput = reopened.getByRole('textbox', { name: '一括操作するタグ' });
    fireEvent.change(tagInput, { target: { value: '操作テスト' } });
    fireEvent.click(reopened.getByRole('button', { name: 'タグを一括追加' }));
    const tagFilter = reopened.getByRole('combobox', { name: 'タグで絞り込む' });
    fireEvent.change(tagFilter, { target: { value: '操作テスト' } });
    expect(reopened.getAllByRole('checkbox')).toHaveLength(2);

    const typeFilter = reopened.getByRole('combobox', { name: '種別で絞り込む' });
    fireEvent.change(typeFilter, { target: { value: CubeType.footSwitch } });
    expect(reopened.getAllByRole('checkbox')).toHaveLength(1);
    const search = reopened.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'ランダム' } });
    expect(reopened.queryByRole('checkbox')).toBeNull();
    fireEvent.change(typeFilter, { target: { value: '' } });
    expect(reopened.getByRole('checkbox', { name: 'ランダム分岐' })).toBeChecked();
    expect(reopened.getByRole('status')).toHaveTextContent('1 件表示・2 件選択（表示外 1 件）');

    fireEvent.click(reopened.getByRole('button', { name: 'タグを一括削除' }));
    expect(reopened.getByText('一致するパーツがありません')).toBeVisible();
    fireEvent.click(reopened.getByRole('button', { name: '選択したパーツを削除' }));
    const confirmation = await screen.findByRole('alertdialog');
    expect(within(confirmation).getByText(/選択した 2 件/)).toBeVisible();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'ごみ箱へ移動' }));
    fireEvent.change(tagFilter, { target: { value: '' } });
    fireEvent.change(search, { target: { value: '' } });
    expect(reopened.getAllByRole('checkbox')).toHaveLength(18);
    expect(reopened.queryByRole('checkbox', { name: '開始スイッチ' })).toBeNull();
    expect(reopened.queryByRole('checkbox', { name: 'ランダム分岐' })).toBeNull();
  });

  it('閲覧専用でも一覧で選択でき、編集操作は表示しない', async () => {
    await openPreviewSession('showcase', 'viewer');
    render(<BoardWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'パーツ一覧' }));
    const list = within(screen.getByRole('region', { name: 'パーツ一覧' }));
    const part = list.getByRole('checkbox', { name: '開始スイッチ' });
    fireEvent.click(part);
    expect(part).toBeChecked();
    expect(list.getAllByRole('button')).toEqual([list.getByRole('button', { name: '選択を解除' })]);
  });

  it('全 20 種キューブのショーケース回路がすべて妥当（checkPart エラー 0 件）である', () => {
    const seed = buildPresetSeed('showcase');
    const cubeTypes = new Set(seed.parts.map((p) => p.cubeType));
    for (const id of Object.keys(CUBE_TYPES)) {
      expect(cubeTypes.has(id as keyof typeof CUBE_TYPES)).toBe(true);
    }
    for (const part of seed.parts) {
      expect(checkPart(part).ok).toBe(true);
    }
  });

  it.each(['パーツ', '空白'])('%sから右ドラッグするとパーツを動かさずに盤面を移動する', async (surface) => {
    await openPreviewSession('showcase', 'owner');
    const { container } = render(<BoardWorkspace />);
    const part = await waitFor(() => {
      const node = container.querySelector<HTMLElement>('.react-flow__node[data-id="p-btn"]');
      if (!node) throw new Error('開始スイッチが見つかりません');
      return node;
    });
    const pane = container.querySelector('.react-flow__pane');
    const viewport = container.querySelector<HTMLElement>('.react-flow__viewport');
    if (!pane || !viewport) throw new Error('盤面が見つかりません');

    const target = surface === 'パーツ' ? part : pane;
    const partTransform = part.style.transform;
    const before = viewport.style.transform;
    const pointer = { pointerId: 1, pointerType: 'mouse', clientY: 10 };
    fireEvent.pointerDown(target, { ...pointer, button: 2, buttons: 2, clientX: 10 });
    expect(fireEvent.contextMenu(target, { button: 2 })).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();

    // Even returning to the starting point after a small movement counts as a drag.
    fireEvent.pointerMove(window, { ...pointer, buttons: 2, clientX: 12 });
    expect(viewport.style.transform).not.toBe(before);
    fireEvent.pointerMove(window, { ...pointer, buttons: 2, clientX: 10 });
    fireEvent.pointerUp(window, { ...pointer, button: 2, buttons: 0, clientX: 10 });
    expect(fireEvent.contextMenu(target, { button: 2 })).toBe(false);

    expect(part.style.transform).toBe(partTransform);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.pointerDown(target, { ...pointer, button: 2, buttons: 2, clientX: 10 });
    fireEvent.pointerUp(target, { ...pointer, button: 2, buttons: 0, clientX: 10 });
    if (surface === 'パーツ') {
      expect(await screen.findByRole('menuitem', { name: '中央に表示' })).toBeVisible();
    } else {
      expect(screen.queryByRole('menu')).toBeNull();
    }
  });

  it('閲覧専用でも同名の検索候補から選んだパーツへ移動して選択できる', async () => {
    const seed = buildPresetSeed('showcase');
    await openPreviewSession('showcase', 'viewer', undefined, {
      ...seed,
      parts: seed.parts.map((part) =>
        part.id === 'p-rnd' ? { ...part, name: '開始スイッチ', x: 3000 } : part,
      ),
    });
    const { container } = render(<BoardWorkspace />);

    fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
    const input = screen.getByRole('searchbox', { name: 'パーツ名' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '存在しない名前' } });
    expect(screen.getByText('一致するパーツがありません')).toBeVisible();

    fireEvent.change(input, { target: { value: '  開始  ' } });
    const results = within(screen.getByRole('list', { name: '検索結果' }));
    expect(results.getAllByRole('button', { name: /開始スイッチ/ })).toHaveLength(2);

    fireEvent.click(results.getByRole('button', { name: /開始スイッチ.*3000/ }));
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(container.querySelector('.react-flow__node[data-id="p-rnd"]')).toHaveClass('selected');
      expect(container.querySelector('.react-flow__node[data-id="p-btn"].selected')).toBeNull();
      const viewport = container.querySelector<HTMLElement>('.react-flow__viewport');
      expect(viewport?.style.transform).toMatch(/^translate\(-\d{4}px,/);
    });

    fireEvent.keyDown(window, { key: 'Delete' });
    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(useSpaceStore.getState().content.parts.has('p-rnd')).toBe(true);
  });

  it('シミュレーション実行・receivedChannels 表示・タイムライン巻き戻しと未来ログ薄表示が動く', async () => {
    measureNodes = true;
    await openPreviewSession('showcase', 'owner');
    let flow: ReactFlowInstance<PartFlowNode, WireFlowEdge> | undefined;
    const { container } = render(<BoardWorkspace onInit={(instance) => { flow = instance; }} />);

    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(20);
    });

    await waitFor(() => expect(flow?.viewportInitialized).toBe(true));
    await act(async () => { await flow?.setViewport({ x: 0, y: 0, zoom: 0.5 }); });
    fireEvent.click(screen.getByRole('button', { name: 'シミュレーション開始' }));
    expect(useBoardStore.getState().sim.isSimulationMode).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '一時停止' }));
    await waitFor(() => expect(container.querySelector('[data-wire-id^="p-btn:"]')).toBeInTheDocument());
    const wire = container.querySelector('[data-wire-id^="p-btn:"][data-wire-id*=">p-rnd:"]');
    expect(wire).toBeInTheDocument();
    // jsdom には SVG のパス計測 API がない。
    for (const path of container.querySelectorAll('[data-wire-id] > path')) {
      Object.assign(path, {
        getTotalLength: () => 100,
        getPointAtLength: (length: number) => ({ x: length, y: 0 }),
      });
    }
    const orb = () => wire?.querySelector('g[aria-hidden="true"] circle');
    const received = () => useBoardStore.getState().sim.nodes.get('p-rnd')?.receivedChannels;
    act(() => useBoardStore.getState().userTrigger('p-btn'));
    expect(orb()).toHaveAttribute('cx', '0');
    expect(received()).not.toContain(1);

    act(() => useBoardStore.getState().tick(PROPAGATION_ROUND_MS / 2));
    expect(orb()).toHaveAttribute('cx', '50');
    expect(received()).not.toContain(1);

    act(() => useBoardStore.getState().setPropagationRoundMs(300, false));
    expect(orb()).toHaveAttribute('cx', '50');
    act(() => useBoardStore.getState().tick(149));
    expect(received()).not.toContain(1);
    act(() => useBoardStore.getState().tick(1));
    act(() => useBoardStore.getState().setPropagationRoundMs(PROPAGATION_ROUND_MS, false));
    expect(orb()).toBeNull();
    expect(received()).toContain(1);
    act(() => useBoardStore.getState().setPropagationRoundMs(250, false));
    act(() => useBoardStore.getState().userTrigger('p-btn'));
    const beforeStep = useBoardStore.getState().sim.timeMs;
    act(() => useBoardStore.getState().step());
    expect(useBoardStore.getState().sim.timeMs - beforeStep).toBe(250);
    act(() => useBoardStore.getState().setPropagationRoundMs(PROPAGATION_ROUND_MS, false));
    expect(useBoardStore.getState().sim.history.entries.length).toBeGreaterThan(2);

    // タイムラインを開いて 1 ステップ巻き戻すと、以降のログが未来項目（data-future="true"）になる
    fireEvent.click(screen.getByRole('button', { name: /タイムライン/ }));
    const stepBackBtn = screen.getByRole('button', { name: '1ステップ戻る ([)' });
    fireEvent.click(stepBackBtn);

    const futureItems = document.querySelectorAll('[data-future="true"]');
    expect(futureItems.length).toBeGreaterThan(0);
    expect(useBoardStore.getState().sim.deliveries).toHaveLength(0);
  });

  it.each(['Delete', 'Backspace'])('%s で選択したパーツを削除し、Ctrl+Z で復元できる', async (key) => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);
    const content = () => useSpaceStore.getState().content;
    const part = content().parts.get('p-btn');

    fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
    const query = screen.getByRole('searchbox', { name: 'パーツ名' });
    fireEvent.change(query, { target: { value: '開始スイッチ' } });
    fireEvent.click(within(screen.getByRole('list', { name: '検索結果' }))
      .getByRole('button', { name: /開始スイッチ/ }));

    fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
    const focusedInput = screen.getByRole('searchbox', { name: 'パーツ名' });
    expect(focusedInput).toHaveFocus();
    expect(fireEvent.keyDown(focusedInput, { key })).toBe(true);
    expect(content().parts.get('p-btn')).toEqual(part);

    fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
    fireEvent.keyDown(window, { key });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(content().parts.has('p-btn')).toBe(false);
    expect(content().parts.size).toBe(19);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(content().parts.get('p-btn')).toEqual(part);
  });

  it('Shift+クリックで選んだパーツをまとめて移動・削除し、各操作を一度で元に戻せる', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);
    const first = await screen.findByTestId('rf__node-p-btn');
    const second = await screen.findByTestId('rf__node-p-rnd');
    const original = useSpaceStore.getState().content.parts;
    const historyLength = useSpaceStore.getState().history.length;

    fireEvent.click(first);
    expect(first).toHaveClass('selected');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyUp(window, { key: 'Escape' });
    expect(first).not.toHaveClass('selected');

    fireEvent.click(first);
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    expect(fireEvent.pointerDown(second, {
      pointerId: 1, pointerType: 'mouse', isPrimary: true, shiftKey: true, buttons: 1,
    })).toBe(true);
    fireEvent.pointerUp(second, {
      pointerId: 1, pointerType: 'mouse', isPrimary: true, shiftKey: true,
    });
    fireEvent.click(second, { shiftKey: true });
    expect(first).toHaveClass('selected');
    expect(second).toHaveClass('selected');
    fireEvent.click(second, { shiftKey: true });
    expect(second).not.toHaveClass('selected');
    fireEvent.click(second, { shiftKey: true });
    fireEvent.keyUp(window, { key: 'Shift' });

    // jsdom の MouseEvent コンストラクタは Vitest の Window プロキシを受け付けない。
    const dragMouse = (target: Window | HTMLElement, type: string, coordinate: number, buttons: number) => {
      const event = new MouseEvent(type, {
        bubbles: true, clientX: coordinate, clientY: coordinate, buttons,
      });
      Object.defineProperty(event, 'view', { value: window });
      fireEvent(target, event);
    };
    dragMouse(first, 'mousedown', 100, 1);
    dragMouse(window, 'mousemove', 115, 1);
    dragMouse(window, 'mousemove', 200, 1);
    dragMouse(first, 'mouseup', 200, 0);

    const moved = useSpaceStore.getState().content.parts;
    expect(moved.get('p-btn')?.x).not.toBe(original.get('p-btn')?.x);
    expect(moved.get('p-rnd')?.x).not.toBe(original.get('p-rnd')?.x);
    expect(useSpaceStore.getState().history).toHaveLength(historyLength + 1);

    fireEvent.keyDown(window, { key: 'Delete' });
    expect(useSpaceStore.getState().content.parts.size).toBe(original.size - 2);
    expect(useSpaceStore.getState().content.parts.has('p-btn')).toBe(false);
    expect(useSpaceStore.getState().content.parts.has('p-rnd')).toBe(false);
    expect(useSpaceStore.getState().history).toHaveLength(historyLength + 2);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(useSpaceStore.getState().content.parts).toEqual(moved);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(useSpaceStore.getState().content.parts).toEqual(original);
  });

  it('Shift+ドラッグで範囲選択し、空白をクリックすると解除する', async () => {
    await openPreviewSession('showcase', 'owner');
    const { container } = render(<BoardWorkspace />);
    await screen.findByTestId('rf__node-p-btn');
    const pane = container.querySelector('.react-flow__pane');
    if (!pane) throw new Error('盤面が見つかりません');

    const pointer = { pointerId: 1, pointerType: 'mouse', isPrimary: true };
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    fireEvent.pointerDown(pane, { ...pointer, clientX: 0, clientY: 0, buttons: 1 });
    fireEvent.pointerMove(pane, { ...pointer, clientX: 1280, clientY: 800, buttons: 1 });
    fireEvent.pointerUp(pane, { ...pointer, clientX: 1280, clientY: 800 });
    fireEvent.click(pane, { shiftKey: true });
    fireEvent.keyUp(window, { key: 'Shift' });
    expect(container.querySelectorAll('.react-flow__node.selected').length).toBeGreaterThan(1);

    fireEvent.click(pane);
    expect(container.querySelector('.react-flow__node.selected')).toBeNull();
  });

  it.each(['操作メニュー', '編集フォーム', 'Ctrl+D'])('%s で複製して取り消しと復元ができる', async (entry) => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);
    const content = () => useSpaceStore.getState().content;
    const source = content().parts.get('p-btn')!;
    const menuButton = screen.getByRole('button', { name: `${source.name}の操作メニュー` });

    if (entry === 'Ctrl+D') {
      fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
      const query = screen.getByRole('searchbox', { name: 'パーツ名' });
      fireEvent.change(query, { target: { value: source.name } });
      fireEvent.click(within(screen.getByRole('list', { name: '検索結果' }))
        .getByRole('button', { name: new RegExp(source.name) }));

      fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
      const focusedInput = screen.getByRole('searchbox', { name: 'パーツ名' });
      expect(focusedInput).toHaveFocus();
      fireEvent.keyDown(focusedInput, { key: 'd', ctrlKey: true });
      expect(content().parts.size).toBe(20);

      fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
      expect(fireEvent.keyDown(window, { key: 'd', ctrlKey: true })).toBe(false);
    } else {
      fireEvent.click(menuButton);
      if (entry === '編集フォーム') {
        fireEvent.click(await screen.findByRole('menuitem', { name: 'パーツを編集' }));
        const dialog = await screen.findByRole('dialog', { name: 'パーツを編集' });
        const name = within(dialog).getByRole('textbox', { name: /パーツ名/ });
        fireEvent.change(name, { target: { value: '編集中の名前' } });
        fireEvent.click(within(dialog).getByRole('button', { name: '複製' }));
        expect(name).toHaveValue('編集中の名前');
        fireEvent.click(within(dialog).getByRole('button', { name: 'キャンセル' }));
      } else {
        fireEvent.click(await screen.findByRole('menuitem', { name: '複製' }));
      }
    }

    expect(content().parts.size).toBe(21);
    const copy = [...content().parts.values()].find((part) => part.id !== source.id && part.name === source.name)!;
    expect(copy).toEqual({ ...source, id: copy.id, order: copy.order, x: source.x + 350 });
    expect(content().parts.get(source.id)).toEqual(source);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(content().parts.has(copy.id)).toBe(false);
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(content().parts.get(copy.id)).toEqual(copy);
  });

  it('編集の Ctrl+Z / Ctrl+Y とシミュレーション履歴の [ / ] が混線せず独立して動く', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(20);
    });

    // シミュレーション開始し 1 回トリガーして履歴を進める
    fireEvent.click(screen.getByRole('button', { name: 'シミュレーション開始' }));
    useBoardStore.getState().userTrigger('p-btn');
    const latestIdx = useBoardStore.getState().sim.historyIndex;
    expect(latestIdx).toBeGreaterThan(0);

    // 同時にノードを移動する（編集履歴へ積む）
    const origX = useSpaceStore.getState().content.parts.get('p-btn')!.x;
    await useSpaceStore.getState().dispatch({ type: 'movePart', id: 'p-btn', x: origX + 120, y: 40 }).done;
    expect(useSpaceStore.getState().content.parts.get('p-btn')!.x).toBe(origX + 120);

    // [ キーはシミュレーション履歴だけを戻し、座標は変わらない
    fireEvent.keyDown(window, { key: '[' });
    expect(useBoardStore.getState().sim.historyIndex).toBe(latestIdx - 1);
    expect(useSpaceStore.getState().content.parts.get('p-btn')!.x).toBe(origX + 120);

    // ] キーでシミュレーション履歴を進める
    fireEvent.keyDown(window, { key: ']' });
    expect(useBoardStore.getState().sim.historyIndex).toBe(latestIdx);

    // Ctrl+Z は編集だけを戻し、シミュレーション履歴位置は変わらない
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-btn')!.x).toBe(origX);
    });
    expect(useBoardStore.getState().sim.historyIndex).toBe(latestIdx);

    // Ctrl+Y で編集をやり直す
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.get('p-btn')!.x).toBe(origX + 120);
    });
  });

  it('閲覧者（viewer）では自動整列・Undo/Redo・削除複製・位置保存を禁止する', async () => {
    await openPreviewSession('showcase', 'viewer');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(20);
    });

    expect(screen.getByText('閲覧専用')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '自動整列' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'やり直す' })).toBeDisabled();

    // 閲覧者ではドラッグ後の commitPositions が正本座標へ戻す
    const origPos = useSpaceStore.getState().content.parts.get('p-btn')!;
    useBoardStore.setState({
      nodes: useBoardStore.getState().nodes.map((n) => (n.id === 'p-btn' ? { ...n, position: { x: 999, y: 999 } } : n)),
    });
    const dispatchSpy = vi.fn();
    useBoardStore.getState().commitPositions(['p-btn'], dispatchSpy, false);
    expect(dispatchSpy).not.toHaveBeenCalled();
    expect(useBoardStore.getState().nodes.find((n) => n.id === 'p-btn')!.position).toEqual({
      x: origPos.x,
      y: origPos.y,
    });

    // J8: 閲覧者では編集不可のため行ハンドル (.part-row-handle) を描画しない
    expect(document.querySelectorAll('.part-row-handle, .part-new-connection-handle')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'パーツ検索' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'パーツ名' }), { target: { value: origPos.name } });
    fireEvent.click(within(screen.getByRole('list', { name: '検索結果' }))
      .getByRole('button', { name: new RegExp(origPos.name) }));
    fireEvent.keyDown(window, { key: 'd', ctrlKey: true });
    expect(useSpaceStore.getState().content.parts.size).toBe(20);

    // メニューを開いても「削除」「複製」は出ない
    const menuButtons = screen.getAllByRole('button', { name: /の操作メニュー$/ });
    if (menuButtons.length > 0) {
      fireEvent.click(menuButtons[0]!);
      expect(await screen.findByText('閲覧専用のため編集できません')).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: '削除' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: '複製' })).not.toBeInTheDocument();
    }
  });

  it('4軸の状態を表示し、直接操作のボタンは種別で選び該当する軸だけで制御する', async () => {
    const seed = buildPresetSeed('empty');
    await openPreviewSession('empty', 'owner', undefined, {
      ...seed,
      parts: [
        { id: 'touch', name: '接触で操作するパーツ', cubeType: CubeType.footSwitch, isTouchable: true },
        { id: 'access', name: 'アクセスで操作するパーツ', cubeType: CubeType.accessSwitch },
        { id: 'counter', name: '直接操作のないパーツ', cubeType: CubeType.commonOther },
        { id: 'action', name: 'アクションエリア', cubeType: CubeType.actionArea },
      ].map(({ isTouchable = false, ...part }, index) => ({
        ...createPart({ ...part, spaceId: seed.spaceId, order: String(index), x: index * 320 }),
        isVisible: false,
        isTouchable,
        isAccessible: false,
        isConnectEnabled: false,
      })),
    });
    let flow: ReactFlowInstance<PartFlowNode, WireFlowEdge> | undefined;
    render(<BoardWorkspace onInit={(instance) => { flow = instance; }} />);
    const touch = within(await screen.findByTestId('rf__node-touch'));
    const access = within(await screen.findByTestId('rf__node-access'));
    const counter = within(await screen.findByTestId('rf__node-counter'));
    const action = within(await screen.findByTestId('rf__node-action'));
    const flags = ['表示OFF', '接触OFF', 'アクセスOFF', '送受信OFF'];
    for (const flag of flags) expect(access.getByText(flag)).toBeVisible();
    expect(touch.queryByText('接触OFF')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'シミュレーション開始' }));
    const touchButton = touch.getByRole('button', { name: '接触でONにする' });
    expect(touchButton).toBeEnabled();
    fireEvent.click(touchButton);
    expect(touch.getByRole('button', { name: '接触でOFFにする' })).toBeEnabled();
    expect(touch.getByText('送受信OFF')).toBeVisible();
    expect(access.getByRole('button', { name: 'アクセスでONにする' })).toBeDisabled();
    expect(access.queryByRole('button', { name: /^接触/ })).not.toBeInTheDocument();
    expect(action.getByRole('button', { name: 'アクション' })).toBeEnabled();
    expect(counter.getAllByRole('button')).toEqual([
      counter.getByRole('button', { name: '直接操作のないパーツの操作メニュー' }),
    ]);

    await waitFor(() => expect(flow?.viewportInitialized).toBe(true));
    await act(async () => { await flow?.zoomTo(0.2); });
    await waitFor(() => expect(access.queryByRole('button')).not.toBeInTheDocument());
    for (const flag of flags) expect(access.getByText(flag)).toBeVisible();
  });

  it('編集時だけ接続ハンドルを表示し、シミュレーション中と簡略表示では隠す', async () => {
    await openPreviewSession('showcase', 'owner');
    let flow: ReactFlowInstance<PartFlowNode, WireFlowEdge> | undefined;
    const handles = () => document.querySelectorAll('.part-row-handle, .part-new-connection-handle');
    render(<BoardWorkspace onInit={(instance) => { flow = instance; }} />);

    await waitFor(() => expect(handles().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'シミュレーション開始' }));
    expect(handles()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'シミュレーション停止' }));
    expect(handles().length).toBeGreaterThan(0);
    await waitFor(() => expect(flow?.viewportInitialized).toBe(true));
    await act(async () => { await flow?.zoomTo(0.2); });
    await waitFor(() => expect(handles()).toHaveLength(0));
  });

  it('0 行のパーツ同士をドラッグして接続し、Esc で取り消し、Enter で確定できる', async () => {
    measureNodes = true;
    const seed = buildPresetSeed('showcase');
    await openPreviewSession('showcase', 'owner', undefined, {
      ...seed,
      parts: seed.parts.slice(0, 2).map((part, index) => index === 0
        ? createPart({ ...part, cubeType: CubeType.footSwitch })
        : createPart({ ...part, cubeType: CubeType.commonOther })),
    });
    const [source, target] = seed.parts;
    if (!source || !target) throw new Error('接続テストにパーツが必要です');
    let flow: ReactFlowInstance<PartFlowNode, WireFlowEdge> | undefined;
    render(<BoardWorkspace onInit={(instance) => { flow = instance; }} />);
    await waitFor(() => expect(flow?.getInternalNode(source.id)?.internals.handleBounds?.source).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'new-connection' })]),
    ));
    await act(async () => { await flow?.setViewport({ x: 0, y: 0, zoom: 0.5 }); });
    const sender = screen.getByText(source.name).closest<HTMLElement>('[data-connection-part]');
    const receiver = (await screen.findByText(target.name)).closest<HTMLElement>('[data-connection-part]');
    if (!sender || !receiver) throw new Error('パーツが描画されていません');
    const from = within(sender).getByTitle('新規接続ポート（ドラッグして接続）');

    function drag(from: Element, to: Element) {
      const previousHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => to });
      try {
        fireEvent.mouseDown(from, { button: 0, clientX: 20, clientY: 20 });
        fireEvent.mouseMove(to, { buttons: 1, clientX: 200, clientY: 100 });
        fireEvent.mouseUp(to, { button: 0, clientX: 200, clientY: 100 });
      } finally {
        if (previousHitTest) Object.defineProperty(document, 'elementFromPoint', previousHitTest);
        else Reflect.deleteProperty(document, 'elementFromPoint');
      }
    }

    drag(from, receiver);
    let popover = await screen.findByRole('dialog', { name: '接続の確認' });
    fireEvent.keyDown(popover, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '接続の確認' })).not.toBeInTheDocument();
    expect(useSpaceStore.getState().content.parts.get(source.id)?.connects).toEqual({});

    drag(from, receiver);
    popover = await screen.findByRole('dialog', { name: '接続の確認' });
    expect(within(popover).getByText(/空きチャンネルを割り当て/)).toBeInTheDocument();
    const label = within(popover).getByRole('textbox', { name: 'ラベル（任意）' });
    fireEvent.change(label, { target: { value: '開始' } });
    fireEvent.keyDown(label, { key: 'Enter' });
    expect(screen.queryByRole('dialog', { name: '接続の確認' })).not.toBeInTheDocument();
    const { parts } = useSpaceStore.getState().content;
    for (const id of [source.id, target.id]) {
      expect(Object.values(parts.get(id)?.connects ?? {})).toEqual([
        expect.objectContaining({ channel: 1, label: '開始' }),
      ]);
    }

    const [createdRowId] = Object.keys(parts.get(source.id)?.connects ?? {});
    const [targetRowId] = Object.keys(parts.get(target.id)?.connects ?? {});
    await waitFor(() => expect(flow?.getInternalNode(source.id)?.internals.handleBounds?.source).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: `row:right:${createdRowId}` })]),
    ));
    drag(within(sender).getAllByTitle('ドラッグして接続')[1]!,
      within(receiver).getAllByTitle('ドラッグして接続')[0]!);
    popover = await screen.findByRole('dialog', { name: '接続の確認' });
    expect(within(popover).getByText(/既存チャンネルを共有/)).toBeInTheDocument();
    fireEvent.click(within(popover).getByRole('button', { name: '接続' }));

    const afterSharing = useSpaceStore.getState().content.parts;
    expect(afterSharing.get(source.id)).toEqual(parts.get(source.id));
    expect(afterSharing.get(target.id)?.connects[targetRowId!]).toEqual(parts.get(target.id)?.connects[targetRowId!]);
    expect(Object.values(afterSharing.get(target.id)?.connects ?? {})).toEqual([
      expect.objectContaining({ channel: 1, label: '開始' }),
      expect.objectContaining({ channel: 1, label: '' }),
    ]);
  });

  it('左下ドックに PNG保存・SVG保存 が並び、空スペースでは無効化、SVG保存 で SVG をダウンロードする', async () => {
    await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(20);
    });

    const pngBtn = screen.getByRole('button', { name: 'PNG保存' });
    const svgBtn = screen.getByRole('button', { name: 'SVG保存' });
    expect(pngBtn).toBeEnabled();
    expect(svgBtn).toBeEnabled();

    let capturedDownload = '';
    let capturedBlob: Blob | null = null;
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      capturedBlob = obj as Blob;
      return 'blob:svg-btn-test';
    });
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const origAppend = document.body.appendChild.bind(document.body);
    const appendSpy = vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) capturedDownload = node.download;
      return origAppend(node);
    });

    try {
      fireEvent.click(svgBtn);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(capturedDownload).toMatch(/^Conflux_Diagram_\d{4}-\d{2}-\d{2}\.svg$/);
      const svgText = await capturedBlob!.text();
      expect(svgText).toContain('<svg ');
      expect(svgText).toContain('開始スイッチ');
    } finally {
      appendSpy.mockRestore();
      clickSpy.mockRestore();
      revokeUrlSpy.mockRestore();
      createUrlSpy.mockRestore();
    }

    // 空スペースでは PNG保存・SVG保存 ともに無効
    await openPreviewSession('empty', 'owner');
    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(0);
    });
    expect(screen.getByRole('button', { name: 'PNG保存' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'SVG保存' })).toBeDisabled();
  });

  it('連続した同じパーツの移動をまとめ、日付別の履歴から移動前に戻せる', async () => {
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
    let timestamp = yesterday.getTime();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => timestamp);
    try {
      await openPreviewSession('showcase', 'owner');
      const { content, dispatch } = useSpaceStore.getState();
      const button = content.parts.get('p-btn')!;
      const otherPart = [...content.parts.values()].find((part) => part.id !== button.id)!;
      const moveButton = (dx: number) =>
        dispatch({ type: 'movePart', id: button.id, x: button.x + dx, y: button.y }).done;

      await moveButton(10);
      await dispatch({ type: 'movePart', id: otherPart.id, x: otherPart.x + 10, y: otherPart.y }).done;
      await moveButton(20);
      await dispatch({ type: 'renameSpace', name: '移動前のスペース名' }).done;
      timestamp = now.getTime();
      await moveButton(30);
      await moveButton(40);
      await moveButton(50);
      await useSpaceStore.getState().session!.settle();

      render(<BoardWorkspace />);
      fireEvent.click(screen.getByRole('button', { name: /編集履歴/ }));
      const panel = screen.getByRole('region', { name: '編集の差分履歴' });
      const dateFormatter = new Intl.DateTimeFormat('ja-JP', {
        year: 'numeric', month: 'long', day: 'numeric',
      });
      const pastDate = within(panel).getByText(dateFormatter.format(yesterday));
      const today = within(panel).getByText(dateFormatter.format(now));
      expect(today.closest('details')).toHaveAttribute('open');
      expect(pastDate.closest('details')).not.toHaveAttribute('open');

      fireEvent.click(pastDate);
      expect(pastDate.closest('details')).toHaveAttribute('open');
      expect(within(panel).getAllByRole('listitem').map((row) =>
        within(row).getByText(/^#\d+$/).textContent,
      )).toEqual(['#7', '#4', '#3', '#2', '#1']);

      fireEvent.click(within(panel).getByRole('button', { name: '移動前へ戻す' }));
      fireEvent.click(await screen.findByRole('button', { name: '巻き戻す' }));
      await waitFor(() => {
        const current = useSpaceStore.getState().content;
        expect(current.parts.get(button.id)?.x).toBe(button.x + 20);
        expect(current.name).toBe('移動前のスペース名');
      });
      expect(useSpaceStore.getState().history.slice(0, 7).map(({ seq }) => seq))
        .toEqual([1, 2, 3, 4, 5, 6, 7]);
    } finally {
      clock.mockRestore();
    }
  });

  it('編集履歴パネルから過去の版へ巻き戻せ、閲覧者では巻き戻し操作を無効化する', async () => {
    const kv = await openPreviewSession('showcase', 'owner');
    render(<BoardWorkspace />);

    await waitFor(() => {
      expect(useBoardStore.getState().nodes.length).toBe(20);
    });

    const origX = useSpaceStore.getState().content.parts.get('p-btn')!.x;
    const origName = useSpaceStore.getState().content.name;

    await useSpaceStore.getState().dispatch({ type: 'movePart', id: 'p-btn', x: origX + 200, y: 40 }).done;
    await useSpaceStore.getState().dispatch({ type: 'renameSpace', name: '履歴テスト改名' }).done;
    await useSpaceStore.getState().session!.settle();

    fireEvent.click(screen.getByRole('button', { name: /編集履歴/ }));
    expect(screen.getByRole('heading', { name: '編集履歴' })).toBeInTheDocument();
    expect(screen.getByText('現在の版')).toBeInTheDocument();

    // 1つ前の履歴（movePart 直後）へ巻き戻す
    const rewindBtns = screen.getAllByRole('button', { name: 'この時点へ戻す' });
    expect(rewindBtns.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(rewindBtns[0]!);

    expect(await screen.findByText('過去の版へ巻き戻し')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '巻き戻す' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.name).toBe(origName);
      expect(useSpaceStore.getState().content.parts.get('p-btn')!.x).toBe(origX + 200);
    });

    // 閲覧者セッションへ切り替えると編集履歴は読めるが巻き戻しボタンが無効
    await openPreviewSession('showcase', 'viewer', kv);
    expect(await screen.findByText('閲覧専用のため履歴へ巻き戻せません')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '記録開始前へ戻す' })).toBeDisabled();
  });
});
