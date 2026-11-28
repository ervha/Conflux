import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalPreviewBackend } from '@/backend';
import {
  GuestStore,
  LocalDiffHistoryStore,
  MemoryStore,
  openGuestSpace,
} from '@/data';
import { InviteJoinView, ShareSpaceDialog } from '@/sharing';
import { useSpaceStore } from '@/stores/useSpaceStore';

describe('ShareSpaceDialog（P14・J2・J4）', () => {
  afterEach(() => {
    useSpaceStore.getState().closeSession();
  });

  it('オーナーは役割別招待の発行（7日・無制限）・コピー・失効、参加者管理と削除時の同時招待失効ができる', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'owner' });
    await backend.ensurePresetSeed('showcase');

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const onSpaceDeleted = vi.fn();
    render(
      <ShareSpaceDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        role="owner"
        source="cloud"
        spaceId="preview-showcase"
        spaceName="サンプル回路 (全16種)"
        onOpenAuth={vi.fn()}
        onSpaceDeleted={onSpaceDeleted}
        onSpaceLeft={vi.fn()}
      />,
    );

    // 所有者移譲 UI が存在しないこと
    expect(screen.queryByText(/移譲/)).not.toBeInTheDocument();

    // 招待一覧読み込み完了を待つ
    await waitFor(() => {
      expect(screen.getByText('発行済みの招待一覧')).toBeInTheDocument();
      expect(screen.getAllByText('有効').length).toBeGreaterThanOrEqual(2);
    });

    // 新規招待リンク発行
    fireEvent.click(screen.getByRole('button', { name: '招待リンクを発行' }));
    const urlInput = (await screen.findByLabelText('発行された招待 URL')) as HTMLInputElement;
    expect(urlInput.value).toContain('/invite?space=preview-showcase');
    expect(urlInput.value).toContain('role=editor');

    fireEvent.click(screen.getAllByRole('button', { name: 'コピー' })[0]!);
    expect(writeText).toHaveBeenCalledWith(urlInput.value);

    // 参加者タブへ移動してメンバー削除（使った招待も同時に取り消されること）
    const membersTab = screen.getByRole('tab', { name: /参加者/ });
    fireEvent.mouseDown(membersTab, { button: 0, ctrlKey: false });
    fireEvent.click(membersTab);

    expect(await screen.findByTitle('member-editor-sample-01')).toBeInTheDocument();
    expect(screen.queryByText(/移譲/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /member-e.*を削除/ }));
    expect(await screen.findByText('参加者をスペースから削除')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '削除する' }));

    await waitFor(() => {
      expect(screen.queryByTitle('member-editor-sample-01')).not.toBeInTheDocument();
    });

    // 招待タブに戻ると削除メンバーが使用した招待が「失効済み」になっている
    const invitesTab = screen.getByRole('tab', { name: '招待リンク' });
    fireEvent.mouseDown(invitesTab, { button: 0, ctrlKey: false });
    fireEvent.click(invitesTab);
    expect(await screen.findByText('失効済み')).toBeInTheDocument();

    // スペース管理タブで改名できる
    const kv = new MemoryStore();
    const gs = new GuestStore(kv);
    await useSpaceStore.getState().openSession(
      openGuestSpace(gs, 'preview-showcase', { createIfMissing: true, defaultName: 'サンプル回路 (全16種)' }),
      { queuePolicy: { delayMs: 0 }, historyStorage: new LocalDiffHistoryStore(kv) },
    );

    const manageTab = screen.getByRole('tab', { name: 'スペース管理' });
    fireEvent.mouseDown(manageTab, { button: 0, ctrlKey: false });
    fireEvent.click(manageTab);

    fireEvent.change(screen.getByLabelText('スペース名の変更'), { target: { value: '改名済みスペース' } });
    fireEvent.click(screen.getByRole('button', { name: '変更を保存' }));
    await waitFor(() => {
      expect(useSpaceStore.getState().content.name).toBe('改名済みスペース');
    });
  });

  it('編集者（editor）には改名・招待管理・参加者管理が表示されず、退出のみ利用できる（J4）', () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'anonymous', initialRole: 'editor' });
    const onSpaceLeft = vi.fn();

    render(
      <ShareSpaceDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        role="editor"
        source="cloud"
        spaceId="preview-showcase"
        spaceName="共有スペース"
        onOpenAuth={vi.fn()}
        onSpaceDeleted={vi.fn()}
        onSpaceLeft={onSpaceLeft}
      />,
    );

    expect(screen.getByText('現在の権限: 編集者')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '招待リンク' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('スペース名の変更')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'スペースを削除' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'このスペースから退出' })).toBeInTheDocument();
  });
});

describe('InviteJoinView（招待リンクからの参加・P12・P14）', () => {
  it('未ログインから匿名ログインで有効な招待に参加でき、無効な招待ではエラーを表示する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    const onJoined = vi.fn();

    const { rerender } = render(
      <InviteJoinView
        backend={backend}
        auth={backend.getAuth()}
        invite={{ spaceId: 'preview-showcase', token: 'demo-invite-editor', role: 'editor' }}
        onJoined={onJoined}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '匿名で参加する（ログイン不要）' }));
    await waitFor(() => {
      expect(onJoined).toHaveBeenCalledWith('preview-showcase');
    });
    expect(backend.getAuth().kind).toBe('anonymous');

    // 無効なトークンでは拒否メッセージが出る
    rerender(
      <InviteJoinView
        backend={backend}
        auth={backend.getAuth()}
        invite={{ spaceId: 'preview-showcase', token: 'invalid-token', role: 'editor' }}
        onJoined={onJoined}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'このまま参加する（匿名）' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('無効または期限切れ');
  });

  it('匿名ログインからの紐付けで already-in-use 時に再ログイン確認を出してから参加できる（P12）', async () => {
    const backend = new LocalPreviewBackend({
      initialAuth: 'anonymous',
      simulateAlreadyInUse: true,
    });
    const onJoined = vi.fn();

    render(
      <InviteJoinView
        backend={backend}
        auth={backend.getAuth()}
        invite={{ spaceId: 'preview-showcase', token: 'demo-invite-editor', role: 'editor' }}
        onJoined={onJoined}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Google アカウントに紐付けて参加' }));
    expect(await screen.findByText('既存の Google アカウントが見つかりました')).toBeInTheDocument();
    expect(onJoined).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '既存の Google アカウントでログインして参加' }));
    await waitFor(() => {
      expect(onJoined).toHaveBeenCalledWith('preview-showcase');
    });
    expect(backend.getAuth().kind).toBe('google');
  });
});
