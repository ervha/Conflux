import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { AuthDialog, LoginMigrationDialog } from '@/auth';
import { LocalPreviewBackend } from '@/backend';
import { BoardWorkspace } from '@/board';
import { EditHistoryPanel } from '@/board/EditHistoryPanel';
import { ChannelBulkEditPanel } from '@/channels';
import {
  GuestStore,
  LocalDiffHistoryStore,
  MemoryStore,
  createGuestCheckStorage,
  exportSpaceJson,
  openGuestSpace,
} from '@/data';
import type { EmailAuth } from '@/data/emailAuth';
import { TELEMETRY_PREFERENCE_KEY } from '@/data/localUserPreferences';
import { ConnectType, CubeType, createPart, type Part } from '@/domain';
import { ChangelogPage } from '@/guide/ChangelogPage';
import { EditorTour } from '@/guide/EditorTour';
import { McpPage } from '@/guide/McpPage';
import { HelpPage } from '@/guide/HelpPage';
import { QuickHelpDialog } from '@/guide/QuickHelpDialog';
import { SitemapPage } from '@/guide/SitemapPage';
import { PartsCatalogPage } from '@/parts-catalog/PartsCatalogPage';
import { ReportDialog } from '@/reports/ReportDialog';
import { InviteJoinView, ShareSpaceDialog } from '@/sharing';
import { CreateSpaceDialog } from '@/spaces';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { startBrowserTelemetry } from '@/telemetry/browser';
import { TELEMETRY_BUFFER_KEY } from '@/telemetry/core';
import type { TelemetryEvent } from '@/telemetry/schema';
import { createLocalTemplateStorage } from '@/templates/localStorage';
import { templateSchema } from '@/templates/schema';
import * as exportPngModule from '@/board/exportPng';
import * as exportSvgModule from '@/board/exportSvg';
import type { VersionMetadata, VersionStorage } from '@/versions/storage';

let stopTelemetry: (() => void) | null = null;
let originalUrl = '';

function enableTelemetry(page: 'editor' | 'invite' | 'parts' | 'help' | 'changelog' | 'research' | 'sitemap' = 'editor') {
  stopTelemetry?.();
  vi.stubEnv('DEV', false);
  window.history.replaceState(null, '', '/?backend=production');
  const handle = startBrowserTelemetry({ page: () => page });
  stopTelemetry = () => handle.dispose();
}

function readCounts(): Partial<Record<TelemetryEvent, number>> {
  const raw = localStorage.getItem(TELEMETRY_BUFFER_KEY);
  if (!raw) return {};
  const records = JSON.parse(raw) as Array<{ counts: Partial<Record<TelemetryEvent, number>> }>;
  const merged: Partial<Record<TelemetryEvent, number>> = {};
  for (const record of records) {
    for (const [key, value] of Object.entries(record.counts)) {
      const event = key as TelemetryEvent;
      merged[event] = (merged[event] ?? 0) + (value ?? 0);
    }
  }
  return merged;
}

function readRawBuffer(): string {
  return localStorage.getItem(TELEMETRY_BUFFER_KEY) ?? '';
}

beforeEach(() => {
  originalUrl = window.location.href;
  localStorage.removeItem(TELEMETRY_BUFFER_KEY);
  localStorage.removeItem(TELEMETRY_PREFERENCE_KEY);
  useShellStore.setState({ sidebarOpen: true, activeDialog: 'none' });
  useBoardStore.setState({ activeDrawer: 'none', focusedChannel: null, highlighted: new Set(), speed: 1 });
});

afterEach(() => {
  stopTelemetry?.();
  stopTelemetry = null;
  useChecklistStore.getState().closeChecklist();
  useSpaceStore.getState().closeSession();
  useSpaceStore.getState().setAuth({ kind: 'guest' });
  localStorage.removeItem(TELEMETRY_BUFFER_KEY);
  localStorage.removeItem(TELEMETRY_PREFERENCE_KEY);
  window.history.replaceState(null, '', originalUrl);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('テレメトリイベントの組み込み', () => {
  it('各ページの表示完了時に固定キーを 1 回ずつ記録する', async () => {
    enableTelemetry('help');
    const help = render(<HelpPage />);
    help.unmount();

    const mcp = render(<McpPage />);
    mcp.unmount();

    const changelog = render(<ChangelogPage entries={[]} />);
    changelog.unmount();

    const sitemap = render(<SitemapPage />);
    sitemap.unmount();

    const parts = render(<PartsCatalogPage />);
    parts.unmount();

    const research = render(<PageTelemetry page="research" />);
    research.rerender(<PageTelemetry page="research" />);
    research.unmount();

    const backend = new LocalPreviewBackend({ initialAuth: 'guest' });
    window.history.replaceState(null, '', '/?backend=production&view=invite&space=sp1&token=tok1&role=editor');
    const app = render(<App backend={backend} />);
    expect(await screen.findByText('スペースへの招待')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'エディタへ戻る' }));
    await waitFor(() => expect(screen.getByRole('toolbar', { name: '盤面操作' })).toBeInTheDocument());
    app.unmount();
    await backend.dispose();

    expect(readCounts()).toEqual({
      page_help: 2,
      page_changelog: 1,
      page_sitemap: 1,
      page_parts: 1,
      page_research: 1,
      page_invite: 1,
      page_editor: 1,
    });
  });

  it('ガイドツアーの開始・スキップ・完了とクイックヘルプ表示を記録する', () => {
    enableTelemetry('editor');

    const skipView = render(<EditorTour theme="light" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'スキップ' }));
    skipView.unmount();

    const escView = render(<EditorTour theme="light" onClose={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'ガイドツアー' }), { key: 'Escape' });
    escView.unmount();

    const completeView = render(<EditorTour theme="light" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    fireEvent.click(screen.getByRole('button', { name: '次へ' }));
    fireEvent.click(screen.getByRole('button', { name: '完了' }));
    completeView.unmount();

    const desktopHelp = render(<QuickHelpDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'ヘルプ' }));
    desktopHelp.unmount();

    const mobileHelp = render(<QuickHelpDialog control={{ onClose: vi.fn() }} />);
    mobileHelp.unmount();

    expect(readCounts()).toEqual({
      tour_start: 3,
      tour_skip: 2,
      tour_complete: 1,
      quick_help_open: 2,
    });
  });

  it('スペース作成（ゲスト/クラウド）・削除・離脱・共有操作を記録する', async () => {
    enableTelemetry('editor');

    const guestBackend = new LocalPreviewBackend({ initialAuth: 'guest' });
    const guestCreate = render(
      <CreateSpaceDialog
        open
        onOpenChange={vi.fn()}
        backend={guestBackend}
        auth={guestBackend.getAuth()}
        onCreated={vi.fn()}
        onOpenAuth={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('スペース名'), { target: { value: '秘密のゲスト回路' } });
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await waitFor(() => expect(readCounts().space_create_guest).toBe(1));
    guestCreate.unmount();
    await guestBackend.dispose();

    const cloudBackend = new LocalPreviewBackend({ initialAuth: 'google' });
    const cloudCreate = render(
      <CreateSpaceDialog
        open
        onOpenChange={vi.fn()}
        backend={cloudBackend}
        auth={cloudBackend.getAuth()}
        onCreated={vi.fn()}
        onOpenAuth={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '作成する' }));
    await waitFor(() => expect(readCounts().space_create_cloud).toBe(1));
    cloudCreate.unmount();

    const spaces = await cloudBackend.listSpaces();
    const spaceId = spaces[0]!.id;
    const transferSpy = vi.spyOn(cloudBackend, 'transferSpaceOwnership').mockResolvedValue(undefined);
    vi.spyOn(cloudBackend, 'listMembers').mockResolvedValue([
      { uid: 'member-2', role: 'editor', joinedAt: 1, inviteId: 'inv-1', inviteIds: ['inv-1'] },
    ]);
    const shareView = render(
      <ShareSpaceDialog
        open
        onOpenChange={vi.fn()}
        backend={cloudBackend}
        auth={cloudBackend.getAuth()}
        role="owner"
        source="cloud"
        spaceId={spaceId}
        spaceName="秘密の共有回路"
        onOpenAuth={vi.fn()}
        onSpaceTransferred={vi.fn()}
        onSpaceDeleted={vi.fn()}
        onSpaceLeft={vi.fn()}
      />,
    );

    await screen.findByText('発行済みの招待一覧');
    fireEvent.click(screen.getByRole('button', { name: '招待リンクを発行' }));
    await waitFor(() => expect(readCounts().share_invite_create).toBe(1));

    fireEvent.mouseDown(screen.getByRole('tab', { name: /参加者/ }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('button', { name: 'member-2 にオーナーを譲渡' }));
    fireEvent.click(screen.getByRole('button', { name: '譲渡する' }));
    await waitFor(() => expect(transferSpy).toHaveBeenCalled());
    expect(readCounts().share_owner_transfer).toBe(1);

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'スペース管理' }), { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole('button', { name: 'スペースを削除' }));
    fireEvent.click(screen.getByRole('button', { name: '削除する' }));
    await waitFor(() => expect(readCounts().space_delete).toBe(1));
    shareView.unmount();

    const leaveSpy = vi.spyOn(cloudBackend, 'leaveSpace').mockResolvedValue(undefined);
    const leaveView = render(
      <ShareSpaceDialog
        open
        onOpenChange={vi.fn()}
        backend={cloudBackend}
        auth={cloudBackend.getAuth()}
        role="editor"
        source="cloud"
        spaceId="shared-1"
        spaceName="秘密の他人回路"
        onOpenAuth={vi.fn()}
        onSpaceTransferred={vi.fn()}
        onSpaceDeleted={vi.fn()}
        onSpaceLeft={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'このスペースから退出' }));
    fireEvent.click(screen.getByRole('button', { name: '退出する' }));
    await waitFor(() => expect(leaveSpy).toHaveBeenCalled());
    expect(readCounts().space_leave).toBe(1);
    leaveView.unmount();

    expect(readRawBuffer()).not.toContain('秘密');
    await cloudBackend.dispose();
  });

  it('認証（Google/メール/匿名）・移行・招待参加・問題報告の成功確定地点だけを記録する', async () => {
    enableTelemetry('editor');

    const signIn = vi.fn<EmailAuth['signIn']>()
      .mockResolvedValueOnce({ kind: 'email', uid: 'u1', email: 'user@example.test', emailVerified: false })
      .mockResolvedValueOnce({ kind: 'email', uid: 'u1', email: 'user@example.test', emailVerified: true });
    const refresh = vi.fn<EmailAuth['refresh']>()
      .mockResolvedValue({ kind: 'email', uid: 'u1', email: 'user@example.test', emailVerified: true });
    const backend = Object.assign(new LocalPreviewBackend({ initialAuth: 'guest' }), {
      emailAuth: {
        signIn,
        register: vi.fn(),
        resetPassword: vi.fn(),
        resendVerification: vi.fn(),
        refresh,
      },
    });

    const authView = render(
      <AuthDialog
        open
        onOpenChange={vi.fn()}
        backend={backend}
        auth={{ kind: 'guest' }}
        onAuthenticated={vi.fn()}
        onSignedOut={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'user@example.test' } });
    fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: 'password-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'メールでログイン' }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(readCounts().auth_login_email).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'メールでログイン' }));
    await waitFor(() => expect(readCounts().auth_login_email).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: 'Google でログイン' }));
    await waitFor(() => expect(readCounts().auth_login_google).toBe(1));
    authView.unmount();

    const redirectBackend = new LocalPreviewBackend({ initialAuth: 'guest' });
    vi.spyOn(redirectBackend, 'checkRedirectResult').mockResolvedValue({
      kind: 'google', uid: 'g-redir', email: 'g@example.test', displayName: 'G',
    });
    const appRedirect = render(<App backend={redirectBackend} />);
    await waitFor(() => expect(readCounts().auth_login_google).toBe(2));
    appRedirect.unmount();
    await redirectBackend.dispose();

    const inviteBackend = new LocalPreviewBackend({ initialAuth: 'guest' });
    vi.spyOn(inviteBackend, 'joinWithInvite').mockResolvedValue(undefined);
    const inviteView = render(
      <InviteJoinView
        backend={inviteBackend}
        auth={{ kind: 'guest' }}
        invite={{ spaceId: 'sp1', token: 'tok1', role: 'editor' }}
        onJoined={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '匿名で参加する（ログイン不要）' }));
    await waitFor(() => expect(readCounts().share_invite_join).toBe(1));
    expect(readCounts().auth_login_anonymous).toBe(1);
    inviteView.unmount();
    await inviteBackend.dispose();

    const migrateBackend = new LocalPreviewBackend({ initialAuth: 'google' });
    const migratePlan = {
      cloud: [],
      candidates: [{ id: 'local-1', name: '秘密の移行スペース', parts: new Map(), memos: {}, trash: [], checks: {} }],
      sameName: [],
    };
    vi.spyOn(migrateBackend, 'executeLoginMigration').mockResolvedValue({
      plan: migratePlan,
      imported: ['local-1'],
      alreadyImported: [],
      removedLocal: [],
      keptLocal: [],
      skippedLocal: [],
    });
    const migrateView = render(
      <LoginMigrationDialog
        open
        onOpenChange={vi.fn()}
        backend={migrateBackend}
        plan={migratePlan}
        onCompleted={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '選択した内容で続行' }));
    await waitFor(() => expect(readCounts().auth_migrate_done).toBe(1));
    migrateView.unmount();
    await migrateBackend.dispose();

    const sendReport = vi.fn().mockRejectedValueOnce(new Error('fail')).mockResolvedValueOnce(undefined);
    const reportView = render(<ReportDialog sendReport={sendReport} />);
    fireEvent.click(screen.getByRole('button', { name: '問題を報告' }));
    fireEvent.change(screen.getByRole('textbox', { name: '件名' }), { target: { value: '秘密の件名' } });
    fireEvent.change(screen.getByRole('textbox', { name: '内容' }), { target: { value: '秘密の本文' } });
    fireEvent.click(screen.getByRole('button', { name: '送信' }));
    await screen.findByRole('alert');
    expect(readCounts().report_submit).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: '送信' }));
    await screen.findByText('報告を送信しました。');
    expect(readCounts().report_submit).toBe(1);
    reportView.unmount();

    expect(readRawBuffer()).not.toContain('秘密');
    expect(readRawBuffer()).not.toContain('user@example.test');
    await backend.dispose();
  });

  it('盤面編集・シミュレーション・ドロワー・配線チェック・履歴巻き戻し・CH一括変更を記録する', async () => {
    enableTelemetry('editor');

    const kv = new MemoryStore();
    const guestStore = new GuestStore(kv);
    await guestStore.load();
    const p1: Part = {
      ...createPart({
        id: 'p1',
        spaceId: 'sp-edit',
        cubeType: CubeType.footSwitch,
        order: 'a',
        name: '秘密スイッチ',
        x: 0,
        y: 0,
      }),
      connects: {
        r1: { type: ConnectType.sendOn, channel: 1, label: '', order: 'a' },
      },
    };
    const p2: Part = createPart({
      id: 'p2',
      spaceId: 'sp-edit',
      cubeType: CubeType.counter,
      order: 'b',
      name: '秘密カウンタ',
      x: 0,
      y: 0,
    });
    await guestStore.saveAll({
      id: 'sp-edit',
      name: '秘密空間',
      parts: new Map<string, Part>([[p1.id, p1], [p2.id, p2]]),
      memos: {},
      trash: [],
      checks: {},
    });

    const handle = openGuestSpace(guestStore, 'sp-edit');
    const historyStorage = new LocalDiffHistoryStore(kv);
    await useSpaceStore.getState().openSession(handle, {
      queuePolicy: { delayMs: 0 },
      historyStorage,
    });
    await useChecklistStore.getState().openChecklist('sp-edit', createGuestCheckStorage(guestStore, 'sp-edit'), {
      canEdit: () => useSpaceStore.getState().canEdit,
      policy: { delayMs: 0 },
    });

    const p3 = createPart({
      id: 'p3',
      spaceId: 'sp-edit',
      cubeType: CubeType.delay,
      order: 'c',
      name: '追加パーツ',
    });
    await useSpaceStore.getState().dispatch({ type: 'addPart', part: p3 }).done;
    await useSpaceStore.getState().dispatch({ type: 'editPart', id: 'p3', edits: [] }).done; // no-op
    await useSpaceStore.getState().dispatch({ type: 'editPart', id: 'p3', edits: [{ path: ['name'], value: '変更後' }] }).done;
    await useSpaceStore.getState().dispatch({ type: 'duplicatePart', id: 'p3' }).done;
    await useSpaceStore.getState().dispatch({
      type: 'connectParts',
      request: { sourcePartId: 'p1', sourceRowId: 'r1', targetPartId: 'p2' },
      channel: 1,
      sourceType: ConnectType.sendOn,
      targetType: ConnectType.incrementCount,
    }).done;
    await useSpaceStore.getState().dispatch({
      type: 'autoLayout',
      positions: new Map([['p1', { x: 40, y: 40 }]]),
    }).done;
    // movePart と bulkAddTag は part_edit に含めない
    await useSpaceStore.getState().dispatch({ type: 'movePart', id: 'p1', x: 80, y: 40 }).done;
    await useSpaceStore.getState().dispatch({ type: 'bulkAddTag', ids: ['p1'], tag: 'tag1' }).done;
    const bulkView = render(<ChannelBulkEditPanel onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '変更を確認して適用' }));
    fireEvent.click(screen.getByRole('button', { name: '変更を適用' }));
    await screen.findByText(/チャンネル ID を一括変更しました/);
    bulkView.unmount();

    await useSpaceStore.getState().dispatch({ type: 'bulkDelete', ids: ['p1', 'p2'] }).done;
    await useSpaceStore.getState().undo()!.done;
    await useSpaceStore.getState().redo()!.done;

    const board = useBoardStore.getState();
    board.syncParts([p1, p2], { resetSimulation: true });
    board.tapRow('p1', 'r1', true, 1); // 非シミュレーション時はフォーカス切替のみで記録しない
    board.toggleSimulation(); // sim_start = 1
    board.userTrigger('p1'); // sim_trigger = 1
    board.tapRow('p1', 'r1', true, 1); // sim_trigger = 2
    board.setSpeed(1); // 同じ速度は記録しない
    board.setSpeed(2); // sim_speed_change = 1
    board.toggleSimulation(); // 停止時は記録しない

    board.toggleDrawer('checklist');
    board.toggleDrawer('checklist'); // 閉じるときは記録しない
    board.toggleDrawer('diagnostics');
    board.toggleDrawer('timeline');
    board.toggleDrawer('history');

    useChecklistStore.getState().toggle('p1', 'r1'); // checklist_toggle = 1
    useChecklistStore.getState().setMany([
      { partId: 'p1', rowId: 'r1', checked: true },
    ]); // 変更なしなので増えない
    useChecklistStore.getState().setMany([
      { partId: 'p1', rowId: 'r1', checked: false },
    ]); // checklist_toggle = 2

    const historyView = render(<EditHistoryPanel onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '記録開始前へ戻す' }));
    fireEvent.click(screen.getByRole('button', { name: '巻き戻す' }));
    await screen.findByText(/巻き戻しました/);
    historyView.unmount();

    expect(readCounts()).toEqual({
      part_add: 1,
      part_edit: 1,
      part_duplicate: 1,
      part_connect_drag: 1,
      auto_layout: 1,
      part_delete: 1,
      undo_redo: 2,
      sim_start: 1,
      sim_trigger: 2,
      sim_speed_change: 1,
      drawer_checklist: 1,
      drawer_diagnostics: 1,
      drawer_timeline: 1,
      drawer_history: 1,
      checklist_toggle: 2,
      channel_bulk_edit: 1,
      history_rewind: 1,
    });
    expect(readRawBuffer()).not.toContain('秘密');
  });

  it('テンプレート・名前つき版・書き出し（.conflux/JSON/SVG/PNG）・読み込みを記録する', async () => {
    enableTelemetry('editor');

    const kv = new MemoryStore();
    const guestStore = new GuestStore(kv);
    await guestStore.load();
    const basePart = createPart({
      id: 'p1',
      spaceId: 'sp-ver',
      cubeType: CubeType.footSwitch,
      order: 'a',
      name: '秘密パーツ',
    });
    await guestStore.saveAll({
      id: 'sp-ver',
      name: '秘密スペース',
      parts: new Map([[basePart.id, basePart]]),
      memos: {},
      trash: [],
      checks: {},
    });

    const savedVersions: VersionMetadata[] = [
      {
        id: 'v1',
        name: '初期版',
        note: '',
        spaceName: '秘密スペース',
        partCount: 1,
        memoCount: 0,
        channelCount: 0,
        createdAt: 1000,
        createdBy: 'u1',
        snapshotVersion: 1,
        payloadEncoding: 'gzip',
        payloadBytes: 128,
      },
    ];
    const versionContent = {
      name: '秘密スペース',
      parts: new Map<string, Part>([[basePart.id, basePart]]),
      memos: {},
    };
    const versionStorage: VersionStorage = {
      spaceId: 'sp-ver',
      list: vi.fn().mockResolvedValue(savedVersions),
      subscribe: (onItems) => {
        onItems(savedVersions);
        return () => undefined;
      },
      loadPayload: vi.fn().mockResolvedValue(versionContent),
      create: vi.fn().mockResolvedValue('v2'),
      updateMeta: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      requireWriter: vi.fn().mockResolvedValue(undefined),
    };

    const handle = openGuestSpace(guestStore, 'sp-ver');
    await useSpaceStore.getState().openSession(handle, {
      queuePolicy: { delayMs: 0 },
      versions: versionStorage,
    });
    // テスト環境で canWrite / versionStorage.spaceId 条件を満たすため role と source を調整
    vi.spyOn(handle, 'role').mockReturnValue('owner');
    Object.defineProperty(handle, 'source', { value: 'cloud' });
    useSpaceStore.setState({ role: 'owner', canEdit: true });

    const tplKv = new MemoryStore();
    let time = 0;
    const personalTemplates = createLocalTemplateStorage(tplKv, 'test', 'u1', () => ++time);
    const existingTpl = templateSchema.parse({
      parts: [{ ...basePart, x: 0, y: 0 }],
      memos: {},
    });
    await personalTemplates.save({ name: '既存ひな形', description: '', tags: [], template: existingTpl });

    useBoardStore.getState().syncParts([basePart], { resetSimulation: true });
    useBoardStore.getState().selectPart('p1');
    useBoardStore.getState().setActiveDrawer('templates');

    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const pngSpy = vi.spyOn(exportPngModule, 'exportBoardPng').mockResolvedValue(undefined);
    const svgSpy = vi.spyOn(exportSvgModule, 'exportBoardSvg').mockImplementation(() => undefined);

    try {
      const workspace = render(<BoardWorkspace personalTemplates={personalTemplates} />);
      act(() => {
        useBoardStore.getState().selectPart('p1');
      });

      // テンプレート作成 (template_save = 1)
      fireEvent.click(screen.getByRole('button', { name: '選択中のパーツから作成' }));
      fireEvent.change(screen.getByLabelText('名前'), { target: { value: '新しいひな形' } });
      fireEvent.click(screen.getByRole('button', { name: '作成' }));
      await waitFor(() => expect(readCounts().template_save).toBe(1));

      // テンプレート編集は template_save に含めない
      const editButtons = screen.getAllByRole('button', { name: '編集' });
      fireEvent.click(editButtons[0]!);
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(readCounts().template_save).toBe(1);

      // テンプレート上書き保存 (template_save = 2)
      const overwriteButtons = screen.getAllByRole('button', { name: '上書き保存' });
      fireEvent.click(overwriteButtons[0]!);
      const dialog = screen.getByRole('dialog');
      fireEvent.click(within(dialog).getByRole('button', { name: '上書き保存' }));
      await waitFor(() => expect(readCounts().template_save).toBe(2));

      // テンプレート中央適用 (template_apply = 1)
      fireEvent.click(screen.getAllByRole('button', { name: '中央に適用' })[0]!);
      await waitFor(() => expect(readCounts().template_apply).toBe(1));

      // SVG / PNG 書き出し
      fireEvent.click(screen.getByRole('button', { name: 'SVG保存' }));
      expect(svgSpy).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'PNG保存' }));
      await waitFor(() => expect(pngSpy).toHaveBeenCalledTimes(1));

      // 編集履歴ドロワー → 名前つき版タブ
      fireEvent.click(screen.getByRole('button', { name: /編集履歴/ }));
      fireEvent.mouseDown(screen.getByRole('tab', { name: '名前つき版' }), { button: 0, ctrlKey: false });

      // 版保存 (version_save = 1)
      fireEvent.click(await screen.findByRole('button', { name: '現在の盤面を版として保存' }));
      fireEvent.change(screen.getByLabelText('版名（必須）'), { target: { value: '保存版' } });
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存' }));
      await waitFor(() => expect(readCounts().version_save).toBe(1));

      // 版書き出し (export_conflux = 1)
      fireEvent.click(screen.getByRole('button', { name: '書き出し' }));
      await waitFor(() => expect(readCounts().export_conflux).toBe(1));

      // 版プレビュー (version_preview = 1) & 復元 (version_restore = 1)
      fireEvent.click(screen.getByRole('button', { name: 'プレビュー' }));
      await waitFor(() => expect(readCounts().version_preview).toBe(1));
      fireEvent.click(await screen.findByRole('button', { name: '復元' }));
      const restoreDialog = await screen.findByRole('dialog');
      fireEvent.click(within(restoreDialog).getByRole('button', { name: '復元' }));
      await waitFor(() => expect(readCounts().version_restore).toBe(1));

      workspace.unmount();

      // App 側のスペース書き出し (.conflux / .json) と読み込み (import_space)
      const appBackend = new LocalPreviewBackend({ initialAuth: 'guest' });
      const appView = render(<App backend={appBackend} />);
      await waitFor(() => expect(useSpaceStore.getState().spaceId).not.toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'スペースの入出力' }));
      fireEvent.click(screen.getByRole('button', { name: '書き出し (.conflux)' }));
      await waitFor(() => expect(readCounts().export_conflux).toBe(2));
      fireEvent.click(screen.getByRole('button', { name: '書き出し (.json)' }));
      await waitFor(() => expect(readCounts().export_json).toBe(1));

      const importedJson = exportSpaceJson(versionContent);
      const fileInput = screen.getByLabelText('スペースファイルを選択');
      fireEvent.change(fileInput, {
        target: { files: [new File([importedJson], 'sample.json', { type: 'application/json' })] },
      });
      await waitFor(() => expect(readCounts().import_space).toBe(1));
      appView.unmount();
      await appBackend.dispose();

      expect(readCounts()).toMatchObject({
        template_save: 2,
        template_apply: 1,
        export_svg: 1,
        export_png: 1,
        version_save: 1,
        version_preview: 1,
        version_restore: 1,
        export_conflux: 2,
        export_json: 1,
        import_space: 1,
      });
    } finally {
      clickSpy.mockRestore();
      revokeUrlSpy.mockRestore();
      createUrlSpy.mockRestore();
    }
  });

  it('パーツ仕様一覧の絞り込み実行だけを記録し、検索語はデバウンスして解除や語自体は記録しない', () => {
    vi.useFakeTimers();
    enableTelemetry('parts');

    render(<PartsCatalogPage />);
    const searchInput = screen.getByLabelText('キーワード検索');

    // 連続入力は 600ms デバウンスで 1 回だけ記録する
    fireEvent.change(searchInput, { target: { value: 'タ' } });
    fireEvent.change(searchInput, { target: { value: 'タイマー' } });
    expect(readCounts().parts_filter_use).toBeUndefined();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(readCounts().parts_filter_use).toBe(1);

    // 600ms 未満でクリアした場合は記録しない
    fireEvent.change(searchInput, { target: { value: 'ディレイ' } });
    fireEvent.click(screen.getByRole('button', { name: '検索語をクリア' }));
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(readCounts().parts_filter_use).toBe(1);

    // あいまい検索トグルは数えない
    fireEvent.click(screen.getByRole('switch', { name: 'あいまい検索' }));
    expect(readCounts().parts_filter_use).toBe(1);

    // 分類・送受信動作は有効な条件への切り替え時だけ数え、解除は数えない
    const categoryGroup = screen.getByRole('group', { name: '分類' });
    fireEvent.click(within(categoryGroup).getByRole('button', { name: /判定エリア/ }));
    expect(readCounts().parts_filter_use).toBe(2);

    const connectSelect = screen.getByLabelText('送信条件・受信動作で絞り込み');
    fireEvent.change(connectSelect, { target: { value: ConnectType.sendOn } });
    expect(readCounts().parts_filter_use).toBe(3);

    fireEvent.click(screen.getAllByRole('button', { name: '絞り込みを解除' })[0]!);
    expect(readCounts().parts_filter_use).toBe(3);

    expect(readRawBuffer()).not.toContain('タイマー');
    expect(readRawBuffer()).not.toContain('ディレイ');
  });
});
