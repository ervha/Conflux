import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { countContributions } from '@/research/contributions';
import { ResearchPage } from '@/research/ResearchPage';
import { buildResearchItems } from '@/research/researchItems';

const sample = [
  { ids: { 詳細確認: 'R-0001', コネクト対応チェック: 'R-0002', カテゴリー確認: 'C-0001' }, name: 'テストパーツ A', src: ['カテゴリ甲', '文献'], price: 0, rarity: 1, detailConfirmed: false, wikiOnly: true },
  { ids: { 詳細確認: 'R-0003', コネクト対応チェック: 'R-0004', カテゴリー確認: 'C-0002' }, name: 'テストパーツ B', src: ['カテゴリ乙', '文献'], price: null, rarity: null, detailConfirmed: true, wikiOnly: false },
];

it('台帳の並べ替えや削除後も記録が元のパーツに対応する', () => {
  const rows = [
    { name: 'A', src: ['文献'], detailConfirmed: false, ids: { 詳細確認: 'R-0001', コネクト対応チェック: 'R-0002', カテゴリー確認: 'C-0001' } },
    { name: 'B', src: ['文献'], detailConfirmed: false, ids: { 詳細確認: 'R-0003', コネクト対応チェック: 'R-0004', カテゴリー確認: 'C-0002' } },
  ];
  const record = { 'R-0003': { state: '検証済み', assignee: '調査者' } };
  const original = buildResearchItems(rows, record).filter(({ name }) => name === 'B');
  expect(buildResearchItems([rows[1], rows[0]], record).filter(({ name }) => name === 'B')).toEqual(original);
  expect(buildResearchItems([rows[1]], record)).toEqual(original);
  expect(original.find(({ id }) => id === 'R-0003')?.assignee).toBe('調査者');
});

it('重複した調査項目 ID を拒否する', () => {
  expect(() => buildResearchItems([sample[0], sample[0]])).toThrow('調査項目 ID が重複しています');
});

describe('実機調査一覧', () => {
  it('既存のIDで、詳細確認済みのパーツにも新しい属性の調査行を作る', () => {
    const items = buildResearchItems(sample);
    expect(items.map(({ id, kind, state }) => [id, kind, state])).toEqual([
      ['R-0001', '詳細確認', '未着手'],
      ['R-0002', 'コネクト対応チェック', '未着手'],
      ['C-0001', 'カテゴリー確認', '未着手'],
      ['R-0003', '詳細確認', '未着手'],
      ['R-0004', 'コネクト対応チェック', '未着手'],
      ['C-0002', 'カテゴリー確認', '未着手'],
    ]);

    expect(items.find(({ id }) => id === 'R-0003')?.content).toBe('回転、スケール、カラー');
    const updated = sample.map((part) => ({ ...part, detailConfirmed: false }));
    expect(buildResearchItems([...updated, { ...sample[0], name: 'テストパーツ C', ids: { 詳細確認: 'R-0005', コネクト対応チェック: 'R-0006', カテゴリー確認: 'C-0003' } }])
      .map(({ id }) => id).filter((id) => id.startsWith('R-')))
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

    expect(screen.getByText('検証済み 1 / 6 件')).toBeInTheDocument();
    const summary = within(screen.getByRole('region', { name: '協力者別の集計' }));
    expect(summary.getByRole('row', { name: '協力者A 1 1 0' })).toBeInTheDocument();
    expect(summary.getByRole('row', { name: '協力者B 1 0 1' })).toBeInTheDocument();
    const itemTable = within(screen.getByRole('region', { name: '調査項目の表' }));
    const verifiedRow = within(screen.getByRole('row', { name: /^R-0001 / }));
    for (const value of ['協力者A', '協力者B', '画面記録', '2026-11-29', '0', '25', '文献']) {
      expect(verifiedRow.getByText(value)).toBeInTheDocument();
    }

    fireEvent.change(screen.getByLabelText('確認の種類'), { target: { value: 'コネクト対応チェック' } });
    expect(itemTable.getAllByRole('rowheader')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('入手元カテゴリ'), { target: { value: 'カテゴリ甲' } });
    expect(itemTable.getAllByRole('rowheader')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('状態'), { target: { value: '検証待ち' } });
    fireEvent.change(screen.getByLabelText('キーワード'), { target: { value: 'ｒ-０００２ 文献' } });
    expect(screen.getByRole('rowheader', { name: 'R-0002' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('状態'), { target: { value: '未着手' } });
    expect(screen.getByRole('status')).toHaveTextContent('条件に一致する調査項目がありません。');
    expect(screen.getByText('検証済み 1 / 6 件')).toBeInTheDocument();
  });

  it('台帳がないときは準備中と表示する', () => {
    render(<ResearchPage items={buildResearchItems([])} />);
    expect(screen.getByRole('status')).toHaveTextContent('調査台帳は準備中です。');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('集計できる検証済みの記録はまだありません。')).toBeInTheDocument();
  });
});

it('検証済みの項目を名前ごとに数え、同じ名前が両方の役割にあっても合計では重複させない', () => {
  const items = buildResearchItems(sample, {
    'R-0001': { state: '検証済み', assignee: ' 協力者A ', verifier: '協力者B' },
    'R-0002': { state: '検証済み', assignee: '協力者A', verifier: '協力者A' },
    'R-0004': { state: '検証待ち', assignee: '協力者C' },
  });

  expect(countContributions(items)).toEqual([
    { name: '協力者A', verified: 2, researched: 2, reviewed: 1 },
    { name: '協力者B', verified: 1, researched: 0, reviewed: 1 },
  ]);
  expect(countContributions(buildResearchItems(sample, {
    'R-0001': { state: '検証済み', assignee: ' ' },
  }))).toEqual([]);
});
