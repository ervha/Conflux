import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { LocalPreviewBackend } from '@/backend';
import { BOARD_PREFS_KEY } from '@/board/preferences';

function normalBackend(initialAuth: 'guest' | 'anonymous' | 'google', isAdmin = false) {
  const backend = new LocalPreviewBackend({ initialAuth });
  Object.defineProperty(backend, 'kind', { value: 'firebase' });
  const getAuth = backend.getAuth.bind(backend);
  if (isAdmin) vi.spyOn(backend, 'getAuth').mockImplementation(() => {
    const auth = getAuth();
    return auth.kind === 'guest' ? auth : { ...auth, isAdmin: true };
  });
  return backend;
}

async function openSettings() {
  fireEvent.click(screen.getByRole('button', { name: '設定' }));
  await screen.findByRole('dialog', { name: '設定' });
}

describe('本番の確認用モード', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['guest', 'anonymous'] as const)('%s では URL に preview があっても切り替えを出さない', async (kind) => {
    vi.stubEnv('CONFLUX_PREVIEW', undefined);
    render(<App backend={normalBackend(kind)} />);
    await openSettings();
    expect(screen.queryByRole('switch', { name: '確認用モード' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('ローカルプレビュー設定')).not.toBeInTheDocument();
  });

  it('管理者クレームがないアカウントには切り替えを出さない', async () => {
    vi.stubEnv('CONFLUX_PREVIEW', undefined);
    const backend = normalBackend('google');
    render(<App backend={backend} />);
    await openSettings();
    expect(screen.queryByRole('switch', { name: '確認用モード' })).not.toBeInTheDocument();
  });

  it('設定から双方向に切り替え、モックの盤面設定を通常モードへ持ち込まない', async () => {
    vi.stubEnv('CONFLUX_PREVIEW', undefined);
    const backend = normalBackend('google', true);
    const listSpaces = vi.spyOn(backend, 'listSpaces');
    render(<App backend={backend} />);
    await openSettings();
    const toggle = screen.getByRole('switch', { name: '確認用モード' });
    expect(toggle).not.toBeChecked();
    const normalListCalls = listSpaces.mock.calls.length;
    const preferences = localStorage.getItem(BOARD_PREFS_KEY);

    fireEvent.click(toggle);
    await screen.findByLabelText('ローカルプレビュー設定');
    await openSettings();
    const previewToggle = screen.getByRole('switch', { name: '確認用モード' });
    expect(previewToggle).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: '40px 格子吸着' }));
    expect(localStorage.getItem(BOARD_PREFS_KEY)).toBe(preferences);
    expect(listSpaces).toHaveBeenCalledTimes(normalListCalls);

    fireEvent.click(previewToggle);
    await waitFor(() => expect(listSpaces.mock.calls.length).toBeGreaterThan(normalListCalls));
    expect(screen.queryByLabelText('ローカルプレビュー設定')).not.toBeInTheDocument();
    await openSettings();
    expect(screen.getByRole('switch', { name: '確認用モード' })).not.toBeChecked();
  });

  it('実アカウントがログアウトすると確認用モードを終了する', async () => {
    vi.stubEnv('CONFLUX_PREVIEW', undefined);
    const backend = normalBackend('google', true);
    render(<App backend={backend} />);
    await openSettings();
    fireEvent.click(screen.getByRole('switch', { name: '確認用モード' }));
    await screen.findByLabelText('ローカルプレビュー設定');

    await act(() => backend.signOut());
    expect(screen.queryByLabelText('ローカルプレビュー設定')).not.toBeInTheDocument();
    await openSettings();
    expect(screen.queryByRole('switch', { name: '確認用モード' })).not.toBeInTheDocument();
  });

  it('通常モードではサイドバーに再生ボタンを出さず、確認用モードのセクションから案内ダイアログ経由で再生できる', async () => {
    vi.stubEnv('CONFLUX_PREVIEW', undefined);
    const backend = normalBackend('google', true);
    render(<App backend={backend} />);

    const sidebar = () => screen.getByRole('complementary', { name: 'サイドバー' });
    expect(within(sidebar()).queryByRole('button', { name: 'ガイドツアーを再生' })).not.toBeInTheDocument();

    await openSettings();
    expect(within(screen.getByRole('dialog', { name: '設定' })).getByRole('button', { name: 'ガイドツアーを再生' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: '確認用モード' }));
    const previewSection = await screen.findByLabelText('ローカルプレビュー設定');
    expect(screen.queryByRole('dialog', { name: '設定' })).not.toBeInTheDocument();

    fireEvent.click(within(previewSection).getByRole('button', { name: 'ガイドツアーを再生' }));
    const intro = screen.getByRole('dialog', { name: 'ガイドツアーのご案内' });
    expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();

    fireEvent.click(within(intro).getByRole('button', { name: 'ガイドを始める' }));
    const tour = screen.getByRole('dialog', { name: 'ガイドツアー' });
    expect(within(tour).getByRole('heading')).toHaveTextContent('パーツを追加する');

    fireEvent.click(within(tour).getByRole('button', { name: 'スキップ' }));
    expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();

    await openSettings();
    expect(within(screen.getByRole('dialog', { name: '設定' })).getByRole('button', { name: 'ガイドツアーを再生' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: '確認用モード' }));
    await waitFor(() => expect(screen.queryByLabelText('ローカルプレビュー設定')).not.toBeInTheDocument());
    expect(within(sidebar()).queryByRole('button', { name: 'ガイドツアーを再生' })).not.toBeInTheDocument();
  });
});
