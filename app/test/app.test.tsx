import { act, fireEvent, within, render, screen, waitFor } from '@testing-library/react';
import { assert, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { LocalPreviewBackend } from '@/backend';
import {
  encodeConfluxFile,
  exportSpaceJson,
  loadLocalUserPreferences,
  readFileBytes,
  saveLocalUserPreferences,
  serializeSpaceExport,
  USER_PREFS_STORAGE_KEY,
  type SpaceContent,
} from '@/data';
import { TELEMETRY_PREFERENCE_KEY } from '@/data/localUserPreferences';
import { TELEMETRY_BUFFER_KEY } from '@/telemetry/core';
import { CubeType, createPart, type Part } from '@/domain';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';

describe('App（スモークテスト・入出力統合）', () => {
  beforeEach(() => {
    useShellStore.setState({ sidebarOpen: true });
    useBoardStore.setState({ activeDrawer: 'none', focusedChannel: null, highlighted: new Set() });
  });

  afterEach(() => {
    useChecklistStore.getState().closeChecklist();
    useSpaceStore.getState().closeSession();
  });

  it('外枠を表示し、ヘッダーには更新履歴リンクを表示しない', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Conflux' })).toBeInTheDocument();
    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('link', { name: /更新履歴/ })).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    const helpLink = within(header).getByRole('link', { name: 'ヘルプ' });
    expect(helpLink).toHaveAttribute('href', '/help/');
    expect(helpLink).toHaveAttribute('target', '_blank');
    expect(helpLink).toHaveAttribute('rel', 'noopener');
    expect(within(header).getByRole('link', { name: 'パーツ仕様一覧' })).toHaveAttribute('href', '/parts/');
  });

  it.each(['guest', 'google'] as const)('%s の一覧を取得中は空表示を出さず、0件なら作成を案内する', async (initialAuth) => {
    const backend = new LocalPreviewBackend({ initialAuth });
    let finishRequest!: () => void;
    const request = new Promise<Awaited<ReturnType<typeof backend.listSpaces>>>((resolve) => {
      finishRequest = () => resolve([]);
    });
    vi.spyOn(backend, 'listSpaces').mockReturnValue(request);
    render(<App backend={backend} />);

    const main = within(screen.getByRole('main'));
    const sidebar = within(screen.getByRole('complementary', { name: 'サイドバー' }));
    expect(main.getByText('スペース一覧を読み込み中…')).toBeVisible();
    expect(sidebar.getByText('スペース一覧を読み込み中…')).toBeVisible();
    expect(main.queryByText('開くスペースがありません')).not.toBeInTheDocument();
    expect(sidebar.queryByText('表示できるスペースがありません')).not.toBeInTheDocument();

    await act(async () => finishRequest());
    expect(await main.findByText('開くスペースがありません')).toBeVisible();
    expect(main.getByRole('button', { name: '新しいスペースを作成' })).toBeVisible();
    expect(sidebar.getByText('表示できるスペースがありません')).toBeVisible();
  });

  it('一覧の取得に失敗するとメインとサイドバーに失敗を表示する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google' });
    vi.spyOn(backend, 'listSpaces').mockRejectedValue(new Error('unavailable'));
    render(<App backend={backend} />);

    const main = within(screen.getByRole('main'));
    const sidebar = within(screen.getByRole('complementary', { name: 'サイドバー' }));
    expect(await main.findByRole('alert')).toHaveTextContent('スペース一覧を読み込めませんでした');
    expect(sidebar.getByRole('alert')).toHaveTextContent('スペース一覧を読み込めませんでした');
    expect(main.queryByText('開くスペースがありません')).not.toBeInTheDocument();
    expect(sidebar.queryByText('表示できるスペースがありません')).not.toBeInTheDocument();
  });

  it('エディタの操作列からページ遷移せずに簡易ヘルプを開く', async () => {
    render(<App />);
    const location = window.location.href;
    const helpButton = screen.getByRole('button', { name: 'ヘルプ' });
    fireEvent.click(helpButton);
    const dialog = await screen.findByRole('dialog', { name: 'ヘルプ' });
    expect(window.location.href).toBe(location);
    expect(within(dialog).getByRole('heading', { name: '基本操作' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: '困ったとき' })).toBeInTheDocument();
    expect(within(dialog).getByText('ヘッダーの「問題を報告」から送信できます。')).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'キーボードショートカット' })).toBeVisible();
    expect(within(dialog).getByText('Backspace')).toBeVisible();
    const helpLink = within(dialog).getByRole('link', { name: '詳しいヘルプを開く' });
    expect(helpLink).toHaveAttribute('href', '/help/');
    expect(helpLink).toHaveAttribute('target', '_blank');
    expect(helpLink).toHaveAttribute('rel', 'noopener');
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }));
    await waitFor(() => expect(helpButton).toHaveFocus());
  });

  it('モバイルの全画面では盤面を維持し、終了すると操作行に戻る', async () => {
    const matchMedia = window.matchMedia;
    const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      ...matchMedia(query),
      matches: query === '(width < 768px)',
    }));
    try {
      render(<App />);
      const enter = await screen.findByRole('button', { name: '盤面を全画面にする' });
      const zoom = screen.getByRole('button', { name: '拡大' });
      fireEvent.click(screen.getByRole('button', { name: 'パーツ一覧' }));
      fireEvent.click(enter);

      expect(screen.queryByRole('banner')).not.toBeInTheDocument();
      expect(screen.queryByRole('toolbar', { name: '盤面操作' })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'パーツ一覧' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '拡大' })).toBe(zoom);
      expect(screen.getByRole('button', { name: '全体表示' })).toBeVisible();

      const exit = screen.getByRole('button', { name: '全画面を終了' });
      expect(exit).toHaveFocus();
      fireEvent.click(exit);
      expect(screen.getByRole('banner')).toBeVisible();
      expect(screen.getByRole('button', { name: '盤面を全画面にする' })).toHaveFocus();
    } finally {
      media.mockRestore();
    }
  });

  it('伝搬の間隔を変更すると端末に保存される', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '設定' }));
    const dialog = await screen.findByRole('dialog', { name: '設定' });
    const slider = within(dialog).getByRole('slider', { name: '伝搬の間隔' });
    fireEvent.change(slider, { target: { value: '250' } });
    expect(slider).toHaveValue('250');
    expect(JSON.parse(localStorage.getItem(USER_PREFS_STORAGE_KEY) ?? '{}').propagationRoundMs).toBe(250);
    useBoardStore.getState().setPropagationRoundMs(100);
  });

  it('設定でアプリの版番号と更新履歴、サイトマップへのリンクを確認できる', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '設定' }));
    const dialog = await screen.findByRole('dialog', { name: '設定' });
    expect(within(dialog).getByText('v0.2.0')).toBeInTheDocument();
    expect(within(dialog).getByText('Conflux を公開しました。ブラウザで回路を組んで、動きをシミュレーションできます。')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: '更新履歴を開く' })).toHaveAttribute('href', '/changelog/');
    const sponsorLink = within(dialog).getByRole('link', { name: '開発を支援する' });
    expect(sponsorLink).toHaveAttribute('href', 'https://github.com/sponsors/ervha');
    expect(sponsorLink).toHaveAttribute('target', '_blank');
    expect(sponsorLink).toHaveAttribute('rel', 'noreferrer');
    const mcpLink = within(dialog).getByRole('link', { name: 'AI との連携' });
    expect(mcpLink).toHaveAttribute('href', '/mcp/');
    expect(mcpLink).toHaveAttribute('target', '_blank');
    const sitemapLink = within(dialog).getByRole('link', { name: 'サイトマップ' });
    expect(sitemapLink).toHaveAttribute('href', '/sitemap/');
    expect(sitemapLink).not.toHaveAttribute('target');
  });

  it('設定のテレメトリをオフにすると未送信分を削除し、他タブの変更も反映する', async () => {
    try {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: '設定' }));
      const dialog = await screen.findByRole('dialog', { name: '設定' });
      const toggle = within(dialog).getByRole('switch', { name: '使用状況とエラー情報を送信する' });
      expect(toggle).toBeChecked();
      expect(within(dialog).getByText(/現在は送信を開始していません/)).toBeInTheDocument();
      expect(within(dialog).getByRole('link', { name: '詳しく見る' })).toHaveAttribute('href', '/privacy/');

      localStorage.setItem(TELEMETRY_BUFFER_KEY, '[]');
      fireEvent.click(toggle);
      expect(toggle).not.toBeChecked();
      expect(within(dialog).getByText('使用状況とエラー情報の送信は停止しています。')).toBeInTheDocument();
      expect(localStorage.getItem(TELEMETRY_BUFFER_KEY)).toBeNull();

      localStorage.setItem(TELEMETRY_PREFERENCE_KEY, 'on');
      fireEvent(window, new StorageEvent('storage', { key: TELEMETRY_PREFERENCE_KEY, storageArea: localStorage }));
      expect(toggle).toBeChecked();
    } finally {
      localStorage.removeItem(TELEMETRY_PREFERENCE_KEY);
      localStorage.removeItem(TELEMETRY_BUFFER_KEY);
    }
  });

  it('パーツ仕様一覧のあいまい検索を既定でオンにし、オフを端末に保存する', async () => {
    const initial = localStorage.getItem(USER_PREFS_STORAGE_KEY);
    localStorage.removeItem(USER_PREFS_STORAGE_KEY);
    try {
      const first = render(<App />);
      fireEvent.click(screen.getByRole('button', { name: '設定' }));
      const toggle = await screen.findByRole('switch', { name: 'あいまい検索' });
      expect(toggle).toBeChecked();
      fireEvent.click(toggle);
      expect(loadLocalUserPreferences().catalogFuzzySearch).toBe(false);
      first.unmount();

      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: '設定' }));
      expect(await screen.findByRole('switch', { name: 'あいまい検索' })).not.toBeChecked();
    } finally {
      if (initial === null) localStorage.removeItem(USER_PREFS_STORAGE_KEY);
      else localStorage.setItem(USER_PREFS_STORAGE_KEY, initial);
    }
  });

  it('サイドバーをボタンで開閉できる（ストアの配線）', () => {
    render(<App />);
    expect(screen.getByRole('complementary', { name: 'サイドバー' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'サイドバーを閉じる' }));
    expect(screen.queryByRole('complementary', { name: 'サイドバー' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'サイドバーを開く' })).toBeInTheDocument();
  });

  it('アカウントのテーマを端末に写し、一覧で選んだテーマは再起動後も適用する', async () => {
    const backend = new LocalPreviewBackend({ initialAuth: 'google' });
    const board = { snapToGrid: false, orthogonal: true, showMinimap: false };
    await backend.saveUserPreferences({ theme: 'dark', board });

    try {
      const first = render(<App backend={backend} />);
      await waitFor(() => {
        expect(loadLocalUserPreferences().theme).toBe('dark');
        expect(document.documentElement).toHaveClass('dark');
      });
      first.unmount();

      saveLocalUserPreferences({ theme: 'light', board, catalogThemeOverride: true });
      useBoardStore.getState().setPreference('orthogonal', false);
      const reopened = render(<App backend={backend} />);
      try {
        await waitFor(() => {
          expect(useBoardStore.getState().orthogonal).toBe(true);
          expect(document.documentElement).not.toHaveClass('dark');
        });
        fireEvent.click(screen.getByRole('button', { name: '設定' }));
        fireEvent.click(await screen.findByRole('switch', { name: '40px 格子吸着' }));
        expect(loadLocalUserPreferences()).toMatchObject({
          theme: 'light',
          catalogThemeOverride: true,
          board: { snapToGrid: true },
        });
        expect(await backend.loadUserPreferences()).toMatchObject({
          theme: 'dark',
          board: { snapToGrid: true },
        });
      } finally {
        reopened.unmount();
      }
    } finally {
      localStorage.removeItem(USER_PREFS_STORAGE_KEY);
      await backend.dispose();
    }
  });

  it('スペース入出力で .conflux と JSON の書き出し・読み込みができ、不正ファイルでは既存スペースを置き換えない', async () => {
    render(<App />);

    await waitFor(() => {
      expect(useSpaceStore.getState().content.parts.size).toBe(20);
    });
    const originalSpaceId = useSpaceStore.getState().spaceId;

    fireEvent.click(screen.getByRole('button', { name: 'スペースの入出力' }));

    // 1. 形式ごとの書き出しを確認
    let exportedName = '';
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:space-export');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const origAppend = document.body.appendChild.bind(document.body);
    const appendSpy = vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      if (node instanceof HTMLAnchorElement) exportedName = node.download;
      return origAppend(node);
    });

    try {
      fireEvent.click(screen.getByRole('button', { name: '書き出し (.conflux)' }));
      await waitFor(() => {
        expect(clickSpy).toHaveBeenCalledTimes(1);
      });
      expect(exportedName).toMatch(/\.conflux$/);
      expect(createUrlSpy).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: '書き出し (.json)' }));
      await waitFor(() => {
        expect(clickSpy).toHaveBeenCalledTimes(2);
      });
      expect(exportedName).toMatch(/\.json$/);
      const jsonBlob = createUrlSpy.mock.calls[1]?.[0];
      assert(jsonBlob instanceof Blob);
      expect(jsonBlob.type).toBe('application/json');
      const jsonFile = new File([jsonBlob], exportedName, { type: jsonBlob.type });
      const json = new TextDecoder().decode(await readFileBytes(jsonFile));
      expect(JSON.parse(json)).toEqual({
        ...serializeSpaceExport(useSpaceStore.getState().content),
        exportedAt: expect.any(String),
      });
    } finally {
      appendSpy.mockRestore();
      clickSpy.mockRestore();
      revokeUrlSpy.mockRestore();
      createUrlSpy.mockRestore();
    }

    const fileInput = screen.getByLabelText('スペースファイルを選択') as HTMLInputElement;

    // 2. 不正データ読み込み時はエラーを表示し、開いているスペースは置き換えない
    const invalidFile = new File(['{"format":"unknown"}'], 'broken.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [invalidFile] } });
    expect(await screen.findByText(/入出力エラー:/)).toBeInTheDocument();
    expect(useSpaceStore.getState().spaceId).toBe(originalSpaceId);
    expect(useSpaceStore.getState().content.parts.size).toBe(20);

    // 3. 素の JSON を読み込むと新しいスペースとして追加される（元のスペースとは別 ID）
    const plainContent: SpaceContent = {
      name: 'JSON取り込みスペース',
      parts: new Map([
        ['temp-1', createPart({ id: 'temp-1', spaceId: 'temp', cubeType: CubeType.footSwitch, order: 'a', name: '取込ボタン' })],
      ]),
      memos: { '5': '取込メモ' },
    };
    const jsonFile = new File([exportSpaceJson(plainContent)], 'plain.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [jsonFile] } });

    await waitFor(() => {
      expect(useSpaceStore.getState().content.name).toBe('JSON取り込みスペース');
    });
    const jsonSpaceId = useSpaceStore.getState().spaceId;
    expect(jsonSpaceId).not.toBe(originalSpaceId);
    expect(useSpaceStore.getState().content.parts.size).toBe(1);
    expect(useSpaceStore.getState().content.memos).toEqual({ '5': '取込メモ' });

    // 4. .conflux ファイルを読み込むとさらに別の新スペースが追加される
    const confluxBytes = await encodeConfluxFile({
      name: 'Conflux圧縮取り込み',
      parts: new Map<string, Part>([
        ['t1', createPart({ id: 't1', spaceId: 'x', cubeType: CubeType.delay, order: 'a', name: '遅延1' })],
        ['t2', createPart({ id: 't2', spaceId: 'x', cubeType: CubeType.counter, order: 'b', name: 'カウンタ2' })],
      ]),
      memos: {},
    });
    const confluxCopy = new Uint8Array(confluxBytes.byteLength);
    confluxCopy.set(confluxBytes);
    const confluxFile = new File([confluxCopy], 'sample.conflux', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [confluxFile] } });

    await waitFor(() => {
      expect(useSpaceStore.getState().content.name).toBe('Conflux圧縮取り込み');
    });
    expect(useSpaceStore.getState().spaceId).not.toBe(originalSpaceId);
    expect(useSpaceStore.getState().spaceId).not.toBe(jsonSpaceId);
    expect(useSpaceStore.getState().content.parts.size).toBe(2);
  });
});
