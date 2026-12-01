import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { App } from '@/App';
import { EDITOR_TOUR_SEEN_KEY, editorTourSteps } from '@/guide/editorTour';
import { PracticeBoard } from '@/guide/PracticeBoard';

it('初回だけ表示し、スキップで元の盤面に戻る', async () => {
  localStorage.removeItem(EDITOR_TOUR_SEEN_KEY);
  const first = render(<App />);
  const tour = screen.getByRole('dialog', { name: 'ガイドツアー' });
  const originalBoard = await screen.findByRole('toolbar', { name: '盤面操作', hidden: true });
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
  expect(screen.queryByRole('dialog', { name: 'ガイドツアー' })).not.toBeInTheDocument();
});

it.each(['ヘルプ', '設定'])('%s からガイドツアーを再生できる', async (entry) => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: entry }));
  const dialog = await screen.findByRole('dialog', { name: entry });
  fireEvent.click(within(dialog).getByRole('button', { name: 'ガイドツアーを再生' }));
  const replay = screen.getByRole('dialog', { name: 'ガイドツアー' });
  expect(within(replay).getByRole('heading')).toHaveTextContent('パーツを追加する');
  fireEvent.click(within(replay).getByRole('button', { name: 'スキップ' }));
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
