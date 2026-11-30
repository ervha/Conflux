import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChangelogPage } from '@/guide/ChangelogPage';
import { HelpPage } from '@/guide/HelpPage';
import { ReferenceHeader } from '@/guide/ReferenceHeader';

describe('ヘルプ', () => {
  it('指定の順に節が並び、目次とスキップリンクから移動できる', () => {
    render(<HelpPage />);
    const titles = [
      'はじめに', '基本操作', 'チャンネル一括変更', '配線チェックと診断の読み方', '共有と招待',
      'データの入出力', '調査一覧の使い方', '困ったとき', 'FAQ',
    ];
    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(titles);
    const toc = within(screen.getByRole('navigation', { name: '目次' }));
    for (const heading of headings) {
      expect(toc.getByRole('link', { name: heading.textContent ?? '' })).toHaveAttribute('href', `#${heading.id}`);
    }
    expect(screen.getByRole('link', { name: '本文へ移動' })).toHaveAttribute('href', '#help-main');
    expect(screen.getByRole('region', { name: '困ったとき' })).toHaveTextContent('「問題を報告」');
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

const referencePages = ['parts/', 'research/', 'help/', 'changelog/'] as const;

it.each(referencePages)('/%s は現在地を示し、他のページへリンクする', (current) => {
  render(<ReferenceHeader current={current} />);
  const nav = screen.getByRole('navigation', { name: 'Conflux' });
  expect(nav.querySelector('[aria-current="page"]')).toBeInTheDocument();
  expect(within(nav).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/', ...referencePages.filter((page) => page !== current).map((page) => `/${page}`),
  ]);
});
