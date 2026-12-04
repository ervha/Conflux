import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChangelogPage } from '@/guide/ChangelogPage';
import { McpPage } from '@/guide/McpPage';
import { HelpPage } from '@/guide/HelpPage';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { SHELL } from '@/theme/dimensions';
import { PartsCatalogPage } from '@/parts-catalog/PartsCatalogPage';
import { ResearchPage } from '@/research/ResearchPage';

describe('ヘルプ', () => {
  it('指定の順に節が並び、目次とスキップリンクから移動できる', () => {
    render(<HelpPage />);
    const titles = [
      'はじめに', '基本操作', 'キーボードショートカット', 'CH 一括変更', '配線チェックと診断の読み方', '共有と招待',
      'データの入出力', 'AI との連携（MCP）', '困ったとき', '開発を支援する', '収集する項目', 'プライバシーポリシーと利用規約', 'FAQ',
    ];
    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(titles);
    const toc = within(screen.getByRole('navigation', { name: '目次' }));
    for (const heading of headings) {
      expect(toc.getByRole('link', { name: heading.textContent ?? '' })).toHaveAttribute('href', `#${heading.id}`);
    }
    expect(screen.getByRole('link', { name: '本文へ移動' })).toHaveAttribute('href', '#help-main');
    expect(screen.getByRole('region', { name: '困ったとき' })).toHaveTextContent('「問題を報告」');
    const sponsorLink = within(screen.getByRole('region', { name: '開発を支援する' })).getByRole('link', { name: '開発を支援する' });
    expect(sponsorLink).toHaveAttribute('href', 'https://github.com/sponsors/ervha');
    expect(sponsorLink).toHaveAttribute('target', '_blank');
    expect(sponsorLink).toHaveAttribute('rel', 'noreferrer');
    const telemetrySection = screen.getByRole('region', { name: '収集する項目' });
    expect(telemetrySection).toHaveTextContent('使用状況とエラー情報を送信する');
    expect(telemetrySection).toHaveTextContent('回路の内容');
    expect(telemetrySection).toHaveTextContent('生のエラーメッセージ');
  });
});

it('本文の順に現在位置を選び、同じ移動先を持つ場合は内側のリンクを強調する', async () => {
  render(
    <>
      <ReferenceSidebarNav label="目次" trackSections links={[
        { href: '#second', label: '後の節', children: [{ href: '#second', label: '後の項目' }] },
        { href: '#first', label: '先の節' },
      ]} />
      <section id="first">先の節の本文</section>
      <section id="second">後の節の本文</section>
    </>,
  );
  const toc = within(screen.getByRole('navigation', { name: '目次' }));
  const secondSection = screen.getByText('後の節の本文');
  const rect = vi.spyOn(secondSection, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, window.innerHeight));

  await waitFor(() => {
    expect(toc.getByRole('link', { current: 'location' })).toHaveTextContent('先の節');
  });

  rect.mockReturnValue(new DOMRect(0, 0));
  fireEvent.scroll(window);
  await waitFor(() => {
    expect(toc.getByRole('link', { current: 'location' })).toHaveTextContent('後の項目');
  });
});

describe('更新履歴', () => {
  it('履歴が空なら案内文を表示する', () => {
    render(<ChangelogPage entries={[]} />);
    expect(screen.getByText('0.2.0 以降の更新をここに載せます。')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('バージョンや日付で並べ替えず、各行にすべての要約を表示する', () => {
    render(<ChangelogPage entries={[
      { version: '0.2.0', date: '2026-11-01', summary: ['初回公開', 'ヘルプ追加'] },
      { version: '0.3.0', date: '2026-11-02', summary: ['修正'] },
    ]} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['0.2.0', '2026-11-01', '初回公開ヘルプ追加'],
      ['0.3.0', '2026-11-02', '修正'],
    ]);
  });
});

it.each([
  { Page: PartsCatalogPage, current: '/parts/' },
  { Page: HelpPage, current: '/help/' },
  { Page: McpPage, current: '/mcp/' },
  { Page: () => <ChangelogPage entries={[]} />, current: null },
  { Page: () => <ResearchPage items={[]} />, current: null },
])('案内ページで共通の移動先と設定を利用できる ($current)', ({ Page, current }) => {
  render(<Page />);
  const header = within(screen.getByRole('banner', { name: 'Conflux' }));
  const nav = within(header.getByRole('navigation', { name: 'Conflux' }));
  expect(nav.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/', '/parts/', '/help/', '/mcp/']);
  expect(nav.getByRole('link', { name: 'ヘルプ' })).not.toHaveAttribute('target');
  expect(nav.queryByRole('link', { current: 'page' })?.getAttribute('href') ?? null).toBe(current);
  expect(header.getByRole('button', { name: '問題を報告' })).toBeVisible();

  const trigger = header.getByRole('button', { name: '設定' });
  fireEvent.click(trigger);
  const dialog = within(screen.getByRole('dialog', { name: '設定' }));
  expect(dialog.getByRole('combobox', { name: '外観テーマ' })).toBeVisible();
  expect(dialog.getByText(/^v[0-9]+\./)).toBeVisible();
  expect(dialog.getByRole('link', { name: '更新履歴を開く' })).toHaveAttribute('href', '/changelog/');
});

it('モバイルの目次は閉じた状態で始まり、共通の幅で開閉できる', () => {
  const matchMedia = window.matchMedia;
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...matchMedia.call(window, query),
    matches: query === '(width < 768px)',
  }));

  try {
    render(<HelpPage />);
    const toggle = screen.getByRole('button', { name: '目次' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('complementary', { name: '目次' })).not.toBeInTheDocument();

    fireEvent.click(toggle);
    const sidebar = screen.getByRole('complementary', { name: '目次' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', sidebar.id);
    expect(sidebar).toHaveStyle({ width: `${SHELL.sidebarWidth}px` });

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(sidebar).toHaveAttribute('inert');
  } finally {
    media.mockRestore();
  }
});

it('MCP の接続先と各クライアントの手順を専用ページに表示する', () => {
  render(<McpPage />);
  expect(screen.getAllByText(/https:\/\/mcp\.conflux\.reiun\.com\/mcp/).length).toBeGreaterThan(0);
  for (const client of ['Claude', 'ChatGPT', 'Cursor', 'Claude Code', 'Gemini CLI', 'Codex']) {
    expect(screen.getByRole('link', { name: `${client} の接続手順` })).toHaveAttribute('href');
  }
});

it('接続先と依頼文をそれぞれコピーできる', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  render(<McpPage />);
  fireEvent.click(screen.getByRole('button', { name: '接続先 URLをコピー' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://mcp.conflux.reiun.com/mcp'));
  expect(await screen.findByText('接続先 URLをコピー済み')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '接続と操作の依頼文をコピー' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('Conflux（https://conflux.reiun.com）について、https://conflux.reiun.com/llms.txt を読んで使い方を説明してください。そのあと、MCP サーバー https://mcp.conflux.reiun.com/mcp に接続して、操作もお願いします。接続には Conflux のアカウント登録と、ブラウザでの認可が必要です。接続できたら、私のスペースの一覧を見せてください。'));
  expect(await screen.findByText('接続と操作の依頼文をコピー済み')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '使い方の依頼文をコピー' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('Conflux（https://conflux.reiun.com）について、https://conflux.reiun.com/llms.txt を読んで、使い方を説明してください。'));
  expect(await screen.findByText('使い方の依頼文をコピー済み')).toBeVisible();
  Reflect.deleteProperty(navigator, 'clipboard');
});
