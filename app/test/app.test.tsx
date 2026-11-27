import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/App';
import { useShellStore } from '@/stores/useShellStore';

describe('App（スモークテスト）', () => {
  beforeEach(() => {
    useShellStore.setState({ sidebarOpen: true });
  });

  it('外枠とバージョンバッジが表示される', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Conflux' })).toBeInTheDocument();
    expect(screen.getByText('v0.1.0')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('サイドバーをボタンで開閉できる（ストアの配線）', () => {
    render(<App />);
    expect(screen.getByRole('complementary', { name: 'サイドバー' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'サイドバーを閉じる' }));
    expect(screen.queryByRole('complementary', { name: 'サイドバー' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'サイドバーを開く' })).toBeInTheDocument();
  });
});
