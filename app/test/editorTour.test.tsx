import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { App } from '@/App';
import { EDITOR_TOUR_SEEN_KEY, editorTourSteps } from '@/guide/editorTour';
import { PracticeBoard } from '@/guide/PracticeBoard';

it('初回は説明ポップアップを表示し、「ガイドを始める」でツアーを開始する', async () => {
  localStorage.removeItem(EDITOR_TOUR_SEEN_KEY);
  const first = render(<App />);
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
  const intro = screen.getByRole('dialog', { name: 'ガイドツアーのご案内' });
  const originalBoard = await screen.findByRole('toolbar', { name: '盤面操作', hidden: true });
  expect(within(intro).getAllByRole('button')).toHaveLength(2);
  fireEvent.click(within(intro).getByRole('button', { name: 'ガイドを始める' }));
  expect(screen.queryByRole('dialog', { name: 'ガイドツアーのご案内' })).not.toBeInTheDocument();

  const tour = screen.getByRole('dialog', { name: 'ガイドツアー' });
  expect(within(tour).getByRole('button', { name: '戻る' })).toBeDisabled();
  fireEvent.click(within(tour).getByRole('button', { name: '次へ' }));
  expect(within(tour).getByRole('heading')).toHaveTextContent('パーツをつなぐ');
  fireEvent.click(within(tour).getByRole('button', { name: '戻る' }));
  expect(within(tour).getByRole('heading')).toHaveTextContent('パーツを追加する');
  fireEvent.click(within(tour).getByRole('button', { name: 'スキップ' }));
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
  expect(screen.getByRole('toolbar', { name: '盤面操作' })).toBe(originalBoard);
  first.unmount();

  render(<App />);
  expect(screen.queryByRole('dialog', { name: 'ガイドツアーのご案内' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
});

it('説明ポップアップで「スキップ」を選ぶとツアーを開始せず、以降は自動で出さない', async () => {
  localStorage.removeItem(EDITOR_TOUR_SEEN_KEY);
  const first = render(<App />);
  const intro = screen.getByRole('dialog', { name: 'ガイドツアーのご案内' });
  const originalBoard = await screen.findByRole('toolbar', { name: '盤面操作', hidden: true });
  fireEvent.click(within(intro).getByRole('button', { name: 'スキップ' }));
  expect(screen.queryByRole('dialog', { name: 'ガイドツアーのご案内' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
  expect(screen.getByRole('toolbar', { name: '盤面操作' })).toBe(originalBoard);
  expect(localStorage.getItem(EDITOR_TOUR_SEEN_KEY)).toBe('1');
  first.unmount();

  render(<App />);
  expect(screen.queryByRole('dialog', { name: 'ガイドツアーのご案内' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
});

it.each(['ヘルプ', '設定'])('%s から説明ポップアップ経由でガイドツアーを再生できる', async (entry) => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: entry }));
  const dialog = await screen.findByRole('dialog', { name: entry });
  fireEvent.click(within(dialog).getByRole('button', { name: 'ガイドツアーを再生' }));
  const intro = screen.getByRole('dialog', { name: 'ガイドツアーのご案内' });
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
  fireEvent.click(within(intro).getByRole('button', { name: 'ガイドを始める' }));
  const replay = screen.getByRole('dialog', { name: 'ガイドツアー' });
  expect(within(replay).getByRole('heading')).toHaveTextContent('パーツを追加する');
  fireEvent.click(within(replay).getByRole('button', { name: 'スキップ' }));
});

it('モバイルの確認用セクションから再生するとサイドバーを閉じて案内ダイアログを開く', async () => {
  const matchMedia = window.matchMedia;
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...matchMedia(query),
    matches: query === '(width < 768px)',
  }));
  try {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'サイドバーを開く' }));
    const previewSection = screen.getByLabelText('ローカルプレビュー設定');
    fireEvent.click(within(previewSection).getByRole('button', { name: 'ガイドツアーを再生' }));
    expect(screen.queryByRole('complementary', { name: 'サイドバー' })).not.toBeInTheDocument();
    const intro = screen.getByRole('dialog', { name: 'ガイドツアーのご案内' });
    fireEvent.click(within(intro).getByRole('button', { name: 'ガイドを始める' }));
    const replay = screen.getByRole('dialog', { name: 'ガイドツアー' });
    expect(within(replay).getByRole('heading')).toHaveTextContent('パーツを追加する');
    fireEvent.click(within(replay).getByRole('button', { name: 'スキップ' }));
  } finally {
    media.mockRestore();
  }
});

it.each([false, true])('練習盤面に各ステップの目印がある（モバイル %s）', async (compact) => {
  const matchMedia = window.matchMedia;
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...matchMedia(query),
    matches: compact && query === '(width < 768px)',
  }));
  try {
    const { container, unmount } = render(<PracticeBoard theme="light" />);
    await screen.findByRole('toolbar', { name: '盤面操作' });
    for (const step of editorTourSteps) {
      expect(container.querySelector(`[data-tour="${step.target}"]`), step.target).toBeInTheDocument();
    }
    const checklist = container.querySelector('[data-tour="wiring-checklist"]');
    expect(checklist?.closest('[role="toolbar"]') !== null).toBe(compact);
    unmount();
  } finally {
    media.mockRestore();
  }
});
