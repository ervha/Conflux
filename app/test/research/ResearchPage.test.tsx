import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import legacyIds from '../../research/legacy-ids.json';
import roster from '../../research/roster.json';
import { countContributions } from '@/research/contributions';
import { ResearchPage } from '@/research/ResearchPage';
import { RESEARCH_KINDS, researchDocumentId, researchKey, researchKeyFromDocumentId } from '@/research/researchIds';
import { buildResearchItems } from '@/research/researchItems';

const sample = [
  { id: 'R-0001', name: 'テストパーツ A', src: ['SG'], detailConfirmed: false },
  { id: 'R-0002', name: 'テストパーツ B', src: ['GP'], detailConfirmed: true },
];

it('パーツ ID は連番で、旧 ID はすべて元のパーツと区分に対応する', () => {
  expect(roster.map(({ id }) => id)).toEqual(
    Array.from({ length: 1944 }, (_, index) => `R-${String(index + 1).padStart(4, '0')}`),
  );
  expect(Object.keys(legacyIds)).toEqual(roster.map(({ id }) => id));
  expect(new Set(Object.values(legacyIds).flatMap(Object.values)).size).toBe(1944 * 3);
  for (const { id } of roster) {
    for (const section of RESEARCH_KINDS) {
      const target = { id, section };
      expect(researchKeyFromDocumentId(researchDocumentId(target))).toBe(researchKey(target));
    }
  }
  expect(researchKeyFromDocumentId('R-0002')).toBe('R-0001-connect');
  expect(researchKeyFromDocumentId('C-0002')).toBe('R-0002-category');
  expect(researchKeyFromDocumentId('R-0001-connect')).toBeUndefined();
  expect(researchKeyFromDocumentId('R-1945-connect')).toBe('R-1945-connect');
});

it('入手元タグを正規化し、指定された9件を初期パーツにする', () => {
  const items = buildResearchItems(roster);
  expect(items.filter(({ sources }) => sources.includes('初期パーツ')).map(({ name }) => name).sort()).toEqual([
    'GPツリー', 'アクセススイッチ', 'イニシャルテレポーター', 'クリエイティブスペース端末',
    'チームコマンド端末', 'チームマグ', '設計図端末', 'チームスペース端末', 'アイテムコンテナ[緑]',
  ].sort());
  expect(items.find(({ name }) => name === 'アイテムコンテナ[緑]')?.sources).toEqual(['初期パーツ']);
  expect(items.find(({ name }) => name === '転移門')?.sources).toEqual(['ACスクラッチ']);
  expect(items.find(({ name }) => name === '『PSO2es』10周年ポスター')?.sources).toEqual(['コラボ']);
  expect(items.every(({ sources }) => new Set(sources).size === sources.length)).toBe(true);
});

it('台帳の並べ替えや削除後も旧記録が元のパーツに対応する', () => {
  const record = { 'R-0003': { state: '検証済み', assignee: '調査者' } };
  const original = buildResearchItems(sample, record)[1];
  expect(buildResearchItems([...sample].reverse(), record)[0]).toEqual(original);
  expect(buildResearchItems([sample[1]], record)[0]).toEqual(original);
  expect(original?.sections.find(({ kind }) => kind === '詳細確認')?.assignee).toBe('調査者');
  expect(original?.sections.find(({ kind }) => kind === '詳細確認')?.content).toBe('回転、スケール、カラー');
});

it('重複したパーツ ID を拒否する', () => {
  expect(() => buildResearchItems([sample[0], sample[0]])).toThrow('調査項目 ID が重複しています');
});

it('パーツごとに1行を表示し、区分を切り替えて結果を読み、状態と入手元で絞り込む', async () => {
  render(<ResearchPage items={buildResearchItems(sample, {
    'R-0001': {
      assignee: '協力者A', verifier: '協力者B', evidence: '画面記録',
      date: '2026-11-29', state: '検証済み', gp: 0, sg: 25,
    },
    'R-0002': { state: '検証待ち' },
    'R-0003': { state: '検証済み' },
    'R-0004': { state: '検証済み' },
    'C-0002': { state: '検証済み' },
  })} />);

  expect(screen.getByRole('progressbar', { name: '検証済みのパーツ' })).toHaveAttribute('aria-valuetext', '1 / 2 件');
  expect(screen.getByRole('progressbar', { name: '詳細確認の検証済み' })).toHaveAttribute('aria-valuenow', '100');
  expect(screen.getByRole('progressbar', { name: '説明文の追加調査' })).toHaveAttribute('aria-valuetext', '1 / 1 件');
  expect(screen.getByRole('progressbar', { name: '回転・スケール・カラー' })).toHaveAttribute('aria-valuetext', '0 / 2 件');
  const summary = within(screen.getByRole('region', { name: '協力者別の集計' }));
  expect(summary.getByRole('row', { name: '協力者A 1 1 0' })).toBeInTheDocument();
  expect(summary.getByRole('row', { name: '協力者B 1 0 1' })).toBeInTheDocument();

  const table = within(screen.getByRole('region', { name: '調査項目の表' }));
  expect(table.getAllByRole('rowheader')).toHaveLength(2);
  const firstRow = within(table.getByRole('row', { name: /^R-0001 / }));
  for (const value of ['検証済み', '検証待ち', '未着手']) {
    expect(firstRow.getByText(value)).toBeInTheDocument();
  }
  fireEvent.click(firstRow.getByRole('button'));
  const dialog = within(screen.getByRole('dialog'));
  for (const value of ['担当者 協力者A', '検証者 協力者B', '証跡 画面記録', '日付 2026-11-29', 'GP 0', 'SG 25']) {
    expect(dialog.getByText(value)).toBeInTheDocument();
  }
  fireEvent.click(dialog.getByRole('button', { name: 'コネクト対応チェック' }));
  expect(dialog.getByRole('button', { name: 'コネクト対応チェック', pressed: true })).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'コネクト対応チェック' })).toHaveAccessibleDescription('検証待ち');
  expect(dialog.getByRole('button', { name: 'カテゴリー確認' })).toHaveAccessibleDescription('未着手');
  fireEvent.click(dialog.getByRole('button', { name: '閉じる' }));

  await waitFor(() => expect(firstRow.getByRole('button')).toHaveFocus());

  const source = screen.getByLabelText('入手元カテゴリ');
  expect(within(source).getAllByRole('option').map((option) => option.textContent)).toEqual([
    'すべて', 'GP', 'SG', 'AC', 'ACスクラッチ', 'コラボ', 'シーズナルイベント交換', '初期パーツ', '実機未確認',
  ]);
  fireEvent.change(source, { target: { value: 'SG' } });
  fireEvent.change(screen.getByLabelText('確認の種類'), { target: { value: 'コネクト対応チェック' } });
  fireEvent.change(screen.getByLabelText('状態'), { target: { value: '検証待ち' } });
  fireEvent.change(screen.getByLabelText('キーワード'), { target: { value: 'ｒ-０００１ SG' } });
  expect(table.getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['R-0001']);
  fireEvent.change(screen.getByLabelText('状態'), { target: { value: '未着手' } });
  expect(screen.getByRole('status')).toHaveTextContent('条件に一致する調査項目がありません。');
  fireEvent.click(screen.getByRole('button', { name: '絞り込みを解除' }));
  expect(screen.getByLabelText('キーワード')).toHaveValue('');
  expect(screen.getByRole('status')).toHaveTextContent('2 件中 1〜2 件を表示');
  expect(screen.getByRole('progressbar', { name: '検証済みのパーツ' })).toHaveAttribute('aria-valuetext', '1 / 2 件');
});

it('台帳がないときは準備中と表示する', () => {
  render(<ResearchPage items={buildResearchItems([])} />);
  expect(screen.getByRole('status')).toHaveTextContent('調査台帳は準備中です。');
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.getByText('集計できる検証済みの記録はまだありません。')).toBeInTheDocument();
});

it('検証済みの区分を名前ごとに数え、同じ名前が両方の役割にあっても合計では重複させない', () => {
  const items = buildResearchItems(sample, {
    'R-0001': { state: '検証済み', assignee: ' 協力者A ', verifier: '協力者B' },
    'R-0002': { state: '検証済み', assignee: '協力者A', verifier: '協力者A' },
    'R-0004': { state: '検証待ち', assignee: '協力者C' },
    'C-0002': { state: '検証済み', assignee: ' ' },
  });

  expect(countContributions(items.flatMap(({ sections }) => sections))).toEqual([
    { name: '協力者A', verified: 2, researched: 2, reviewed: 1 },
    { name: '協力者B', verified: 1, researched: 0, reviewed: 1 },
  ]);
});
