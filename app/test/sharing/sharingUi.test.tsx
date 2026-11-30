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
        onSpaceTransferred={vi.fn()}
        onSpaceLeft={vi.fn()}
      />,
    );

    // 招待一覧読み込み完了を待つ
    await waitFor(() => {
      expect(screen.getByText('発行済みの招待一覧')).toBeInTheDocument();
      expect(screen.getAllByText('有効').length).toBeGreaterThanOrEqual(2);
    });

    // 新規招待リンク発行
    fireEvent.click(screen.getByRole('button', { name: '招待リンクを発行' }));
    const urlInput = (await screen.findByLabelText('発行された招待 URL')) as HTMLInputElement;
    expect(urlInput.value).toContain('/invite?space=preview-showcase');
    expect(urlInput.value).not.toContain('/connect/');
    expect(urlInput.value).toContain('role=editor');

    fireEvent.click(screen.getAllByRole('button', { name: 'コピー' })[0]!);
    expect(writeText).toHaveBeenCalledWith(urlInput.value);

    // 参加者タブへ移動してメンバー削除（使った招待も同時に取り消されること）
    const membersTab = screen.getByRole('tab', { name: /参加者/ });
    fireEvent.mouseDown(membersTab, { button: 0, ctrlKey: false });
    fireEvent.click(membersTab);

    expect(await screen.findByTitle('member-editor-sample-01')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /にオーナーを譲渡/ })).toHaveLength(2);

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

  it('参加者の短縮 UID と役割を確認してからオーナーを譲渡する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google', initialRole: 'owner' });
    await backend.ensurePresetSeed('showcase');
    const onSpaceTransferred = vi.fn();
    render(
      <ShareSpaceDialog
        open
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        role="owner"
        source="cloud"
        spaceId="preview-showcase"
        spaceName="サンプル回路"
        onOpenAuth={vi.fn()}
        onSpaceDeleted={vi.fn()}
        onSpaceLeft={vi.fn()}
        onSpaceTransferred={onSpaceTransferred}
      />,
    );

    fireEvent.mouseDown(screen.getByRole('tab', { name: /参加者/ }), { button: 0, ctrlKey: false });
    const target = await screen.findByRole('button', { name: 'member-v…e-02 にオーナーを譲渡' });
    fireEvent.click(target);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('member-v…e-02（閲覧者）');
    expect(screen.getByRole('alertdialog')).toHaveTextContent('元に戻すには移し返してもらう必要があります');
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(onSpaceTransferred).not.toHaveBeenCalled();
    expect(await backend.listSpaces()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'preview-showcase', role: 'owner' }),
    ]));

    fireEvent.click(target);
    fireEvent.click(screen.getByRole('button', { name: '譲渡する' }));
    await waitFor(() => expect(onSpaceTransferred).toHaveBeenCalledOnce());
    expect(await backend.listSpaces()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'preview-showcase', role: 'editor' }),
    ]));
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
        onSpaceTransferred={vi.fn()}
        onSpaceLeft={onSpaceLeft}
      />,
    );

    expect(screen.getByText('現在の権限: 編集者')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '招待リンク' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('スペース名の変更')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'スペースを削除' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'このスペースから退出' })).toBeInTheDocument();
  });

  it('複数の招待を使った参加者を削除するとすべて失効済みになり、件数付きの通知が出る（#73）', async () => {
    const backend = new LocalPreviewBackend({
      initialAuth: 'google',
      initialRole: null,
      seedDemoSharing: false,
    });
    const spaceId = await backend.createSpace('複数招待削除テスト');
    const invA = await backend.createInvite(spaceId, 'editor');
    const invB = await backend.createInvite(spaceId, 'viewer');

    await backend.signInAnonymously();
    await backend.joinWithInvite(spaceId, invA.token, 'editor');
    await backend.joinWithInvite(spaceId, invB.token, 'viewer');

    await backend.signInWithGoogle();
    backend.setPreviewRoleOverride('owner');

    render(
      <ShareSpaceDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        role="owner"
        source="cloud"
        spaceId={spaceId}
        spaceName="複数招待削除テスト"
        onOpenAuth={vi.fn()}
        onSpaceDeleted={vi.fn()}
        onSpaceTransferred={vi.fn()}
        onSpaceLeft={vi.fn()}
      />,
    );

    const membersTab = screen.getByRole('tab', { name: /参加者/ });
    fireEvent.mouseDown(membersTab, { button: 0, ctrlKey: false });
    fireEvent.click(membersTab);

    expect(await screen.findByTitle('preview-anon-uid-001')).toBeInTheDocument();
    expect(screen.getByText(/計 2 件/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /preview-.*を削除/ }));
    expect(
      await screen.findByText(/使用した未失効の招待リンクもすべて同時に取り消されます/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '削除する' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      '参加者を外し、使用していた招待リンク（2 件）を取り消しました。',
    );
    await waitFor(() => {
      expect(screen.queryByTitle('preview-anon-uid-001')).not.toBeInTheDocument();
    });

    const invitesTab = screen.getByRole('tab', { name: '招待リンク' });
    fireEvent.mouseDown(invitesTab, { button: 0, ctrlKey: false });
    fireEvent.click(invitesTab);

    await waitFor(() => {
      expect(screen.getAllByText('失効済み')).toHaveLength(2);
    });
  });

  it('閲覧者へ降格すると使用済み招待がすべて失効し、昇格時は失効しない（#72）', async () => {
    const backend = new LocalPreviewBackend({
      initialAuth: 'google',
      initialRole: null,
      seedDemoSharing: false,
    });
    const spaceId = await backend.createSpace('役割変更テスト');
    const viewInv = await backend.createInvite(spaceId, 'viewer');

    await backend.signInAnonymously();
    await backend.joinWithInvite(spaceId, viewInv.token, 'viewer');

    await backend.signInWithGoogle();
    backend.setPreviewRoleOverride('owner');

    render(
      <ShareSpaceDialog
        open={true}
        onOpenChange={vi.fn()}
        backend={backend}
        auth={backend.getAuth()}
        role="owner"
        source="cloud"
        spaceId={spaceId}
        spaceName="役割変更テスト"
        onOpenAuth={vi.fn()}
        onSpaceDeleted={vi.fn()}
        onSpaceTransferred={vi.fn()}
        onSpaceLeft={vi.fn()}
      />,
    );

    const membersTab = screen.getByRole('tab', { name: /参加者/ });
    fireEvent.mouseDown(membersTab, { button: 0, ctrlKey: false });
    fireEvent.click(membersTab);

    const roleTrigger = await screen.findByRole('combobox', { name: /preview-.*の役割/ });
    // 閲覧者 → 編集者へ昇格しても招待は失効しない
    fireEvent.click(roleTrigger);
    fireEvent.click(await screen.findByRole('option', { name: '編集者' }));

    expect(await screen.findByRole('status')).toHaveTextContent('参加者の役割を「編集者」へ変更しました。');
    expect(screen.getByRole('status')).not.toHaveTextContent('失効');

    const invitesTab = screen.getByRole('tab', { name: '招待リンク' });
    fireEvent.mouseDown(invitesTab, { button: 0, ctrlKey: false });
    fireEvent.click(invitesTab);
    expect(await screen.findByText('有効')).toBeInTheDocument();
    expect(screen.queryByText('失効済み')).not.toBeInTheDocument();

    // 編集者 → 閲覧者へ降格すると使用済み招待が失効する
    fireEvent.mouseDown(membersTab, { button: 0, ctrlKey: false });
    fireEvent.click(membersTab);

    const roleTriggerAfter = await screen.findByRole('combobox', { name: /preview-.*の役割/ });
    fireEvent.click(roleTriggerAfter);
    fireEvent.click(await screen.findByRole('option', { name: '閲覧者' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      '参加者の役割を「閲覧者」へ変更し、使用していた招待リンク（1 件）を失効しました。',
    );

    fireEvent.mouseDown(invitesTab, { button: 0, ctrlKey: false });
    fireEvent.click(invitesTab);
    expect(await screen.findByText('失効済み')).toBeInTheDocument();
  });

  it('失効失敗時はエラーを表示し、古い通知を出さず、参加者を削除・降格しない（昇格は可能）', async () => {
    const backend = new LocalPreviewBackend({
      initialAuth: 'google',
      initialRole: 'owner',
    });
    await backend.ensurePresetSeed('showcase');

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
        onSpaceDeleted={vi.fn()}
        onSpaceTransferred={vi.fn()}
        onSpaceLeft={vi.fn()}
      />,
    );

    const membersTab = screen.getByRole('tab', { name: /参加者/ });
    fireEvent.mouseDown(membersTab, { button: 0, ctrlKey: false });
    fireEvent.click(membersTab);

    expect(await screen.findByTitle('member-editor-sample-01')).toBeInTheDocument();

    // 一度別の通知を出した状態でも、失敗時に「取り消しました」が残らないこと
    backend.simulateInviteRevokeError = true;

    // 削除失敗
    fireEvent.click(screen.getByRole('button', { name: /member-e.*を削除/ }));
    fireEvent.click(await screen.findByRole('button', { name: '削除する' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('招待リンクの失効に失敗したため');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByTitle('member-editor-sample-01')).toBeInTheDocument();

    // 降格失敗
    const editorTrigger = screen.getByRole('combobox', { name: /member-e.*の役割/ });
    fireEvent.click(editorTrigger);
    fireEvent.click(await screen.findByRole('option', { name: '閲覧者' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('招待リンクの失効に失敗したため');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /member-e.*の役割/ })).toHaveTextContent('編集者');

    // 閲覧者 → 編集者の昇格は失効処理を伴わないため成功する
    const viewerTrigger = screen.getByRole('combobox', { name: /member-v.*の役割/ });
    fireEvent.click(viewerTrigger);
    fireEvent.click(await screen.findByRole('option', { name: '編集者' }));

    expect(await screen.findByRole('status')).toHaveTextContent('参加者の役割を「編集者」へ変更しました。');
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: /member-v.*の役割/ })).toHaveTextContent('編集者');
    });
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
