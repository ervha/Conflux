// 段階6 確認方法（評価ドキュメント 8.1）: 権限の表を画面操作で確かめる統合テスト。
// guest / anonymous(editor/viewer) / google(owner/editor/viewer) の全6区分で、
// 外枠・共有ダイアログ・新規作成・CH一括変更・盤面・チェックの可否を画面操作で検証する。
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { LocalPreviewBackend } from '@/backend';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';

describe('権限表の画面操作テスト（8.1 段階6）', () => {
  let restoreClientRects: (() => void) | undefined;

  beforeEach(() => {
    const origOffsetW = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const origOffsetH = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this instanceof HTMLElement && this.classList.contains('react-flow')) return 1280;
        return origOffsetW?.get ? origOffsetW.get.call(this) : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        if (this instanceof HTMLElement && this.classList.contains('react-flow')) return 800;
        return origOffsetH?.get ? origOffsetH.get.call(this) : 0;
      },
    });
    restoreClientRects = () => {
      if (origOffsetW) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetW);
      if (origOffsetH) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origOffsetH);
    };

    useShellStore.setState({ sidebarOpen: true, activeDialog: 'none', themePreference: 'light' });
    useBoardStore.setState({ activeDrawer: 'none', focusedChannel: null, highlighted: new Set() });
  });

  afterEach(() => {
    restoreClientRects?.();
    restoreClientRects = undefined;
    useChecklistStore.getState().closeChecklist();
    useSpaceStore.getState().closeSession();
  });

  it('1. ゲスト（未ログイン）は端末内で編集・新規作成・改名はできるがクラウド共有はできない', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    expect(screen.getByRole('button', { name: '新規作成' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'スペースの入出力' }));
    expect(screen.getByRole('button', { name: '読み込み (.conflux / .json)' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '自動整列' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText('クラウド共有はログイン後に利用できます')).toBeInTheDocument();
    expect(screen.getByLabelText('スペース名の変更')).toBeInTheDocument();
  });

  it.each(['guest', 'google'] as const)('%s の削除ボタンから削除欄と確認画面に進める', async (initialAuth) => {
    const backend = new LocalPreviewBackend({ initialAuth, initialRole: 'owner' });
    render(<App backend={backend} />);

    const sidebar = within(screen.getByRole('complementary', { name: 'サイドバー' }));
    fireEvent.click(sidebar.getByRole('button', { name: '新規作成' }));
    const spaceName = '削除確認用スペース';
    fireEvent.change(await screen.findByLabelText('スペース名'), { target: { value: spaceName } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await waitFor(() => expect(useSpaceStore.getState().content.name).toBe(spaceName));

    fireEvent.click(sidebar.getByRole('button', { name: 'スペースを削除' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'スペースの共有・管理' }));
    const deleteButton = dialog.getByRole('button', { name: 'スペースを削除' });
    const deleteLabel = initialAuth === 'guest' ? '端末内のスペースを削除' : 'スペースを削除';
    expect(dialog.getByRole('heading', { name: deleteLabel })).toHaveFocus();

    fireEvent.click(deleteButton);
    let confirmation = within(await screen.findByRole('alertdialog', { name: 'スペースを削除' }));
    expect(confirmation.getByText(`「${spaceName}」を削除します。この操作は取り消せません。`)).toBeVisible();
    fireEvent.click(confirmation.getByRole('button', { name: 'キャンセル' }));
    expect((await backend.listSpaces()).some((space) => space.name === spaceName)).toBe(true);

    fireEvent.click(deleteButton);
    confirmation = within(await screen.findByRole('alertdialog', { name: 'スペースを削除' }));
    fireEvent.click(confirmation.getByRole('button', { name: '削除する' }));
    await waitFor(async () => {
      expect((await backend.listSpaces()).some((space) => space.name === spaceName)).toBe(false);
    });
  });

  it('2. 匿名ログイン（編集者）は編集できるが、新規スペース作成・取り込み・改名・招待管理はできない（J3・J4）', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'anonymous', initialRole: 'editor' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    expect(screen.getByRole('button', { name: '新規作成' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'スペースの入出力' }));
    expect(screen.getByRole('button', { name: '読み込み (.conflux / .json)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '自動整列' })).toBeEnabled();

    expect(screen.queryByRole('button', { name: 'スペースを削除' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText('現在の権限: 編集者')).toBeInTheDocument();
    expect(screen.queryByLabelText('スペース名の変更')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '招待リンク' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'このスペースから退出' })).toBeEnabled();
  });

  it('3. 匿名ログイン（閲覧者）は閲覧と退出のみで、盤面・チェック・CH一括変更・新規作成をすべて禁止する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'anonymous', initialRole: 'viewer' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    expect(screen.getByText('閲覧専用')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新規作成' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '自動整列' })).toBeDisabled();

    const panelSwitches = screen.getByRole('group', { name: 'パネル切替' });
    fireEvent.click(within(panelSwitches).getByRole('button', { name: 'CH 一括変更' }));
    expect(await screen.findByText('閲覧専用のためチャンネル ID は変更できません')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'スペースを削除' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText('現在の権限: 閲覧者')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'このスペースから退出' })).toBeEnabled();
  });

  it('4. Google ログイン（オーナー）は新規作成・招待発行・参加者管理・改名・削除ができ、移譲UIは存在しない', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'owner' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    // 新規作成ダイアログでクラウド作成できる
    fireEvent.click(screen.getByRole('button', { name: '新規作成' }));
    expect(await screen.findByText('クラウド保存')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('スペース名'), { target: { value: 'オーナー作成クラウド' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));

    await waitFor(() => {
      expect(useSpaceStore.getState().content.name).toBe('オーナー作成クラウド');
    });

    // 共有ダイアログで招待・参加者・管理タブが揃い、所有者移譲はない
    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByRole('tab', { name: '招待リンク' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /参加者/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'スペース管理' })).toBeInTheDocument();
    expect(screen.queryByText(/移譲/)).not.toBeInTheDocument();
  });

  it('5. Google ログイン（他者スペースの編集者）は他スペース新規作成はできるが、共有中スペースの改名・管理はできない', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'editor' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    expect(screen.getByRole('button', { name: '新規作成' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '自動整列' })).toBeEnabled();

    expect(screen.queryByRole('button', { name: 'スペースを削除' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText('現在の権限: 編集者')).toBeInTheDocument();
    expect(screen.queryByLabelText('スペース名の変更')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '招待リンク' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'このスペースから退出' })).toBeEnabled();
  });

  it('編集者は配線チェックから用途メモを追加・編集できる', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'editor' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    fireEvent.click(screen.getByRole('button', { name: /配線チェック/ }));
    const addName = 'CH 003 の用途メモを追加';
    const editName = 'CH 003 の用途メモを編集';
    fireEvent.click(await screen.findByRole('button', { name: addName }));
    const addDialog = within(screen.getByRole('dialog'));
    fireEvent.change(addDialog.getByRole('textbox', { name: '用途メモ' }), { target: { value: '照明の電源' } });
    fireEvent.click(addDialog.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('照明の電源')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: editName }));
    const editDialog = within(screen.getByRole('dialog'));
    const memo = editDialog.getByRole('textbox', { name: '用途メモ' });
    expect(memo).toHaveValue('照明の電源');
    fireEvent.change(memo, { target: { value: '舞台照明の電源' } });
    fireEvent.click(editDialog.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('舞台照明の電源')).toBeInTheDocument();
    expect(screen.queryByText('照明の電源')).not.toBeInTheDocument();
  });

  it('6. Google ログイン（他者スペースの閲覧者）は編集・改名・共有管理ができず、配線チェックも読み取り専用になる', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'viewer' });
    render(<App backend={backend} />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });

    expect(screen.getByText('閲覧専用')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '自動整列' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /配線チェック/ }));
    expect(await screen.findByText('閲覧専用のためチェック状態は変更できません')).toBeInTheDocument();
    expect(await screen.findAllByText('用途メモなし')).not.toHaveLength(0);
    expect(screen.queryByRole('button', { name: /の用途メモを(追加|編集)$/ })).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'スペースを削除' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText('現在の権限: 閲覧者')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'このスペースから退出' })).toBeEnabled();
  });
});
