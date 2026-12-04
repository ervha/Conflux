import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteHeader } from '@/shell/SiteHeader';
import type { SitePage } from '@/sitePages';

function mockCompactViewport(compact: boolean) {
  const matchMedia = window.matchMedia;
  return vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...matchMedia.call(window, query),
    matches: compact && query === '(width < 768px)',
  }));
}

function renderHeader(current: SitePage = '') {
  return render(
    <SiteHeader
      current={current}
      showTelemetryNotice={false}
      settings={{
        open: false,
        onOpenChange: () => {},
        themePreference: 'system',
        onChangeThemePreference: () => {},
      }}
    />,
  );
}

describe('SiteHeader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('PC 幅ではページリンクを横並びで表示し、メニューボタンを出さない', () => {
    mockCompactViewport(false);
    renderHeader('');

    const header = within(screen.getByRole('banner', { name: 'Conflux' }));
    const nav = within(header.getByRole('navigation', { name: 'Conflux' }));
    expect(nav.queryByRole('button', { name: 'ページメニュー' })).not.toBeInTheDocument();
    expect(nav.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/', '/parts/', '/help/', '/mcp/']);
    expect(nav.getByRole('link', { current: 'page' })).toHaveTextContent('エディタ');
  });

  it('スマホ幅ではページリンクをメニューに畳み、テーマ選択・問題を報告・設定を残す', () => {
    mockCompactViewport(true);
    renderHeader('parts/');

    const header = within(screen.getByRole('banner', { name: 'Conflux' }));
    expect(header.queryByRole('link')).not.toBeInTheDocument();
    expect(header.getByRole('button', { name: 'ページメニュー' })).toBeVisible();
    expect(header.getByRole('combobox', { name: '外観テーマ' })).toBeVisible();
    expect(header.getByRole('button', { name: '問題を報告' })).toBeVisible();
    expect(header.getByRole('button', { name: '設定' })).toBeVisible();
  });

  it('スマホ幅のメニューを開くとページ一覧が表示され、現在のページが分かる', () => {
    mockCompactViewport(true);
    renderHeader('parts/');

    fireEvent.keyDown(screen.getByRole('button', { name: 'ページメニュー' }), { key: 'Enter' });
    const menu = within(screen.getByRole('menu'));
    const items = menu.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['エディタ', 'パーツ仕様一覧', 'ヘルプ', 'AI との連携（MCP）']);
    expect(items.map((item) => item.getAttribute('href'))).toEqual(['/', '/parts/', '/help/', '/mcp/']);
    expect(menu.queryByRole('menuitem', { name: /更新履歴/ })).not.toBeInTheDocument();

    const currentItem = menu.getByRole('menuitem', { current: 'page' });
    expect(currentItem).toHaveTextContent('パーツ仕様一覧');
    expect(currentItem.querySelector('svg')).not.toBeNull();
    expect(menu.getByRole('menuitem', { name: 'ヘルプ' })).not.toHaveAttribute('target');
  });

  it('エディタからのヘルプは新しいタブで開き、ヘッダー外のページでは現在ページ印を付けない', () => {
    mockCompactViewport(true);
    const { unmount } = renderHeader('');
    fireEvent.keyDown(screen.getByRole('button', { name: 'ページメニュー' }), { key: 'Enter' });
    const helpItem = within(screen.getByRole('menu')).getByRole('menuitem', { name: 'ヘルプ' });
    expect(helpItem).toHaveAttribute('target', '_blank');
    expect(helpItem).toHaveAttribute('rel', 'noopener');
    unmount();

    renderHeader('changelog/');
    fireEvent.keyDown(screen.getByRole('button', { name: 'ページメニュー' }), { key: 'Enter' });
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { current: 'page' })).not.toBeInTheDocument();
  });

  it('スマホ幅のメニューは項目選択や外側操作で閉じる', async () => {
    mockCompactViewport(true);
    renderHeader('');

    const trigger = screen.getByRole('button', { name: 'ページメニュー' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const helpItem = within(screen.getByRole('menu')).getByRole('menuitem', { name: 'ヘルプ' });
    fireEvent.click(helpItem);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(screen.getByRole('menu')).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });
});
