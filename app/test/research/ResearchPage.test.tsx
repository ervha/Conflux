import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResearchPage } from '@/research/ResearchPage';
import { buildResearchItems } from '@/research/researchItems';

const sample = [
  { name: 'テストパーツ A', src: 'カテゴリ甲', price: 0, rarity: 1, detailConfirmed: false, wikiOnly: true },
  { name: 'テストパーツ B', src: 'カテゴリ乙', price: null, rarity: null, detailConfirmed: true, wikiOnly: false },
];

describe('実機調査一覧', () => {
  it('台帳の並び順で発番し、確認済みの詳細は省く', () => {
    const items = buildResearchItems(sample);
    expect(items.map(({ id, kind, state }) => [id, kind, state])).toEqual([
      ['R-0001', '詳細確認', '未着手'],
      ['R-0002', 'コネクト対応チェック', '未着手'],
      ['R-0004', 'コネクト対応チェック', '未着手'],
    ]);

    const updated = sample.map((part) => ({ ...part, detailConfirmed: false }));
    expect(buildResearchItems([...updated, { ...sample[0], name: 'テストパーツ C' }]).map(({ id }) => id))
      .toEqual(['R-0001', 'R-0002', 'R-0003', 'R-0004', 'R-0005', 'R-0006']);
    expect(buildResearchItems(sample)).toEqual(items);
  });

  it('担当・証跡・検証・報酬を反映し、検証済みだけを進捗に数える', () => {
    render(<ResearchPage items={buildResearchItems(sample, {
      'R-0001': {
        assignee: '協力者A', verifier: '協力者B', evidence: '画面記録',
        date: '2026-11-29', state: '検証済み', gp: 0, sg: 25,
      },
      'R-0002': { state: '検証待ち' },
    })} />);

    expect(screen.getByText('検証済み 1 / 3 件')).toBeInTheDocument();
    const verifiedRow = within(screen.getByRole('row', { name: /^R-0001 / }));
    for (const value of ['協力者A', '協力者B', '画面記録', '2026-11-29', '0', '25', '文献']) {
      expect(verifiedRow.getByText(value)).toBeInTheDocument();
    }

    fireEvent.change(screen.getByLabelText('確認の種類'), { target: { value: 'コネクト対応チェック' } });
    expect(screen.getAllByRole('rowheader')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('入手元カテゴリ'), { target: { value: 'カテゴリ甲' } });
    expect(screen.getAllByRole('rowheader')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('状態'), { target: { value: '検証待ち' } });
    fireEvent.change(screen.getByLabelText('キーワード'), { target: { value: 'ｒ-０００２ 文献' } });
    expect(screen.getByRole('rowheader', { name: 'R-0002' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('状態'), { target: { value: '未着手' } });
    expect(screen.getByRole('status')).toHaveTextContent('条件に一致する調査項目がありません。');
    expect(screen.getByText('検証済み 1 / 3 件')).toBeInTheDocument();
  });

  it('台帳がないときは準備中と表示する', () => {
    render(<ResearchPage items={buildResearchItems([])} />);
    expect(screen.getByRole('status')).toHaveTextContent('調査台帳は準備中です。');
    expect(screen.queryByRole('table')).toBeNull();
  });
});
