import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import roster from '../../research/roster.json';
import { countContributions } from '@/research/contributions';
import { ResearchAccountControls } from '@/research/ResearchAccountControls';
import { ResearchPage } from '@/research/ResearchPage';
import { RESEARCH_KEY, RESEARCH_KINDS, researchKey } from '@/research/researchIds';
import { buildResearchItems } from '@/research/researchItems';
import type { ResearchStore } from '@/research/researchStore';

const sample = [
  { id: 'R-0001', name: 'テストパーツ A', src: ['SG'], detailConfirmed: false },
  { id: 'R-0002', name: 'テストパーツ B', src: ['GP'], detailConfirmed: true },
];

it('パーツ ID は連番で、区分別の文書 ID は新形式に一致する', () => {
  expect(roster.map(({ id }) => id)).toEqual(
    Array.from({ length: 2084 }, (_, index) => `R-${String(index + 1).padStart(4, '0')}`),
  );
  for (const { id } of roster) {
    for (const section of RESEARCH_KINDS) {
      const target = { id, section };
      expect(researchKey(target)).toMatch(RESEARCH_KEY);
    }
  }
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

it('台帳の並べ替えや削除後も記録が元のパーツに対応する', () => {
  const record = { 'R-0002-detail': { state: '検証済み', assignee: '調査者' } };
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
    'R-0001-detail': {
      assignee: '協力者A', verifier: '協力者B', evidence: '画面記録',
      date: '2026-11-29', state: '検証済み', gp: 0, sg: 25,
    },
    'R-0001-connect': { state: '検証待ち' },
    'R-0002-detail': { state: '検証済み' },
    'R-0002-connect': { state: '検証済み' },
    'R-0002-category': { state: '検証済み' },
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

it('優先調査の表を調査項目と同じ条件で絞り込み、進捗の集計対象は変えない', () => {
  const roster = [
    { ...sample[0], priority: true },
    { ...sample[1], priority: true },
    { id: 'R-0003', name: 'テストパーツ C', src: ['SG'], detailConfirmed: false },
  ];
  render(<ResearchPage items={buildResearchItems(roster, {
    'R-0001-connect': { state: '検証待ち' },
    'R-0002-connect': { state: '検証済み' },
    'R-0003-connect': { state: '検証待ち' },
  })} />);

  const priorityRows = () => within(screen.getByRole('region', { name: '優先調査の表' }))
    .getAllByRole('rowheader').map((header) => header.textContent);
  expect(priorityRows()).toEqual(['R-0001', 'R-0002']);
  fireEvent.change(screen.getByLabelText('キーワード'), { target: { value: 'テストパーツ' } });
  fireEvent.change(screen.getByLabelText('入手元カテゴリ'), { target: { value: 'SG' } });
  fireEvent.change(screen.getByLabelText('確認の種類'), { target: { value: 'コネクト対応チェック' } });
  fireEvent.change(screen.getByLabelText('状態'), { target: { value: '検証待ち' } });
  expect(priorityRows()).toEqual(['R-0001']);
  const priority = within(screen.getByRole('region', { name: '優先調査' }));
  expect(priority.getByRole('progressbar', { name: '検証済みのパーツ' })).toHaveAttribute('aria-valuetext', '0 / 2 件');
  expect(screen.getAllByRole('progressbar', { name: '検証済みのパーツ' })[0]).toHaveAttribute('aria-valuetext', '0 / 3 件');

  fireEvent.change(screen.getByLabelText('キーワード'), { target: { value: 'テストパーツ C' } });
  expect(screen.queryByRole('region', { name: '優先調査' })).toBeNull();
  expect(within(screen.getByRole('region', { name: '調査項目の表' })).getByRole('rowheader')).toHaveTextContent('R-0003');
  fireEvent.click(screen.getByRole('button', { name: '絞り込みを解除' }));
  expect(priorityRows()).toEqual(['R-0001', 'R-0002']);
});

it('検証済みの区分を名前ごとに数え、同じ名前が両方の役割にあっても合計では重複させない', () => {
  const items = buildResearchItems(sample, {
    'R-0001-detail': { state: '検証済み', assignee: ' 協力者A ', verifier: '協力者B' },
    'R-0001-connect': { state: '検証済み', assignee: '協力者A', verifier: '協力者A' },
    'R-0002-connect': { state: '検証待ち', assignee: '協力者C' },
    'R-0002-category': { state: '検証済み', assignee: ' ' },
  });

  expect(countContributions(items.flatMap(({ sections }) => sections))).toEqual([
    { name: '協力者A', verified: 2, researched: 2, reviewed: 1 },
    { name: '協力者B', verified: 1, researched: 0, reviewed: 1 },
  ]);
});

it('accountControls がないときは調査設定の歯車ボタンを表示しない', () => {
  render(<ResearchPage items={buildResearchItems(sample)} />);
  expect(screen.queryByRole('button', { name: '調査設定' })).toBeNull();
  expect(screen.getByRole('button', { name: '設定' })).toBeInTheDocument();
});

it('調査設定の歯車ボタンから開くダイアログ内で管理者サインインとエラーを表示する', async () => {
  const onSwitchAccount = vi.fn();
  const baseItems = buildResearchItems(sample);
  const { rerender } = render(
    <ResearchPage
      items={baseItems}
      accountControls={
        <ResearchAccountControls
          isAdmin={false}
          pending={false}
          error=""
          onSwitchAccount={onSwitchAccount}
        />
      }
    />,
  );

  expect(screen.queryByText('管理者モード')).toBeNull();
  expect(screen.queryByRole('button', { name: '管理者として Google でサインイン' })).toBeNull();

  const gearButton = screen.getByRole('button', { name: '調査設定' });
  fireEvent.click(gearButton);

  const dialog = await screen.findByRole('dialog', { name: '調査設定' });
  const signInButton = within(dialog).getByRole('button', { name: '管理者として Google でサインイン' });
  fireEvent.click(signInButton);
  expect(onSwitchAccount).toHaveBeenCalledTimes(1);

  rerender(
    <ResearchPage
      items={baseItems}
      accountControls={
        <ResearchAccountControls
          isAdmin={false}
          pending={false}
          error="この Google アカウントには管理者権限がありません。"
          onSwitchAccount={onSwitchAccount}
        />
      }
    />,
  );

  expect(within(screen.getByRole('dialog', { name: '調査設定' })).getByRole('alert')).toHaveTextContent(
    'この Google アカウントには管理者権限がありません。',
  );
  fireEvent.click(within(screen.getByRole('dialog', { name: '調査設定' })).getByRole('button', { name: '閉じる' }));
  expect(screen.getByRole('button', { name: '設定' })).toBeInTheDocument();
});

it('管理者モード中は画面側に「管理者モード」を残し、ダイアログ内でサインアウトとエラーを表示する', async () => {
  const onSwitchAccount = vi.fn();
  const adminStore: ResearchStore = {
    uid: 'admin-1',
    isAdmin: true,
    subscribeRecords: (read) => {
      read(new Map());
      return () => undefined;
    },
    subscribeMaster: (read) => {
      read([]);
      return () => undefined;
    },
    send: async () => undefined,
    saveMaster: async () => undefined,
  };

  const baseItems = buildResearchItems(sample);
  const { rerender } = render(
    <ResearchPage
      items={baseItems}
      store={adminStore}
      accountControls={
        <ResearchAccountControls
          isAdmin
          pending={false}
          error=""
          onSwitchAccount={onSwitchAccount}
        />
      }
    />,
  );

  expect(screen.getByText('管理者モード')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '管理者からサインアウト' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '調査設定' }));
  const dialog = await screen.findByRole('dialog', { name: '調査設定' });
  fireEvent.click(within(dialog).getByRole('button', { name: '管理者からサインアウト' }));
  expect(onSwitchAccount).toHaveBeenCalledTimes(1);

  rerender(
    <ResearchPage
      items={baseItems}
      store={adminStore}
      accountControls={
        <ResearchAccountControls
          isAdmin
          pending={false}
          error="サインアウトできませんでした。"
          onSwitchAccount={onSwitchAccount}
        />
      }
    />,
  );

  expect(screen.getByText('管理者モード')).toBeInTheDocument();
  expect(within(screen.getByRole('dialog', { name: '調査設定' })).getByRole('alert')).toHaveTextContent(
    'サインアウトできませんでした。',
  );
});
