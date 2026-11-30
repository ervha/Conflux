import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { ResearchPage } from '@/research/ResearchPage';
import { researchKey } from '@/research/researchIds';
import { buildResearchItems } from '@/research/researchItems';
import { saveResearchName } from '@/research/researchName';
import {
  advanceResearch, canWithdrawResearch, initialConnectItems, researchRecordSchema,
  type MasterItem, type ResearchKind, type ResearchRecord, type ResearchRecords,
} from '@/research/researchRecords';
import type { ResearchStore } from '@/research/researchStore';

const items = buildResearchItems([
  { id: 'R-0001', name: 'テストパーツ', src: ['GP'], detailConfirmed: true, priority: true },
]);
let records: Map<string, ResearchRecord>;
let master: MasterItem[];

beforeEach(() => {
  localStorage.clear();
  records = new Map();
  master = [
    { id: 'example', label: '基本設定・表示', kind: 'connect' },
    { id: 'literature', label: '文献のカテゴリー', kind: 'category' },
  ];
});

function visit(uid: string, name: string, isAdmin = false) {
  saveResearchName(name);
  let publishRecords: (next: ResearchRecords) => void;
  let publishMaster: (next: readonly MasterItem[]) => void;
  const store: ResearchStore = {
    uid,
    isAdmin,
    subscribeRecords(read) {
      publishRecords = read;
      read(records);
      return () => undefined;
    },
    subscribeMaster(read) {
      publishMaster = read;
      read(master);
      return () => undefined;
    },
    async send(action) {
      const key = researchKey(action);
      const record = advanceResearch(records.get(key), action, uid, '2026-11-29', isAdmin);
      records = new Map(records);
      if (record) {
        records.set(key, record);
      } else {
        records.delete(key);
      }
      publishRecords(records);
    },
    async saveMaster(item) {
      master = [...master.filter(({ id }) => id !== item.id), item];
      publishMaster(master);
    },
  };
  return render(<ResearchPage items={items} store={store} />);
}

function openItem(section: ResearchKind = '詳細確認', table = '調査項目の表') {
  const rows = within(screen.getByRole('region', { name: table }));
  fireEvent.click(rows.getByRole('button', { name: 'テストパーツ' }));
  const dialog = within(screen.getByRole('dialog', { name: 'テストパーツ' }));
  fireEvent.click(dialog.getByRole('button', { name: section }));
  return dialog;
}

async function clickInDialog(name: string) {
  await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name })));
}

function select(label: string, value: string) {
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(label), { target: { value } });
}

it('優先調査の行から担当表明・属性の結果送信を行い、別の名前で検証すると進捗と集計を更新する', async () => {
  const author = visit('author', '調査者A');
  const openPriorityItem = () => openItem('詳細確認', '優先調査の表');
  const claim = openPriorityItem();
  expect(claim.queryByLabelText('回転')).toBeNull();
  await clickInDialog('担当を表明');
  expect(screen.queryByRole('dialog')).toBeNull();
  const regularTable = within(screen.getByRole('region', { name: '調査項目の表' }));
  const priorityTable = within(screen.getByRole('region', { name: '優先調査の表' }));
  expect(regularTable.getByRole('row', { name: /^R-0001 / })).toHaveTextContent('調査中');
  await waitFor(() => expect(priorityTable.getByRole('button', { name: 'テストパーツ' })).toHaveFocus());

  const entry = openPriorityItem();
  expect(entry.queryByRole('textbox', { name: '説明文・従来の属性' })).toBeNull();
  expect(entry.getByText('説明文・従来の属性は確認済み')).toBeInTheDocument();
  select('回転', '対応');
  select('スケール', '非対応');
  select('カラー', '片方のみ');
  await clickInDialog('結果を送信');
  const submitted = openPriorityItem();
  expect(submitted.getByText('片方のみ')).toBeInTheDocument();
  expect(submitted.queryByRole('button', { name: '検証済みにする' })).toBeNull();
  fireEvent.click(submitted.getByRole('button', { name: 'コネクト対応チェック' }));
  expect(submitted.getByRole('button', { name: '担当を表明' })).toBeEnabled();
  author.unmount();

  const sameName = visit('another-device', '調査者A');
  const sameNameDialog = openPriorityItem();
  expect(sameNameDialog.queryByRole('button', { name: '検証済みにする' })).toBeNull();
  expect(sameNameDialog.queryByRole('button', { name: '担当表明を取り消す' })).toBeNull();
  sameName.unmount();
  const reviewer = visit('another-device', '検証者B');
  expect(openPriorityItem().getByText('片方のみ')).toBeInTheDocument();
  await clickInDialog('検証済みにする');
  const priority = within(screen.getByRole('region', { name: '優先調査' }));
  expect(priority.getByRole('progressbar', { name: '詳細確認の検証済み' })).toHaveAttribute('aria-valuetext', '1 / 1 件');
  expect(priority.getByRole('progressbar', { name: '検証済みのパーツ' })).toHaveAttribute('aria-valuetext', '0 / 1 件');
  expect(screen.getByRole('progressbar', { name: '回転・スケール・カラー' })).toHaveAttribute('aria-valuetext', '1 / 1 件');
  expect(screen.getByRole('row', { name: '検証者B 1 0 1' })).toBeInTheDocument();
  reviewer.unmount();

  visit('author', '調査者A');
  const verified = openPriorityItem();
  expect(verified.getByRole('button', { name: '担当表明を取り消す' })).toBeDisabled();
  expect(verified.getByText('検証済みのため、担当表明は取り消せません。')).toBeInTheDocument();
});

it.each([false, true])('担当表明を取り消すと未着手になり、別の人が担当できる（提出済み: %s）', async (submitted) => {
  const author = visit('author', '調査者A');
  openItem();
  await clickInDialog('担当を表明');
  openItem();
  if (submitted) {
    select('回転', '対応');
    select('スケール', '非対応');
    select('カラー', '片方のみ');
    fireEvent.change(screen.getByLabelText('証跡'), { target: { value: '調査メモ' } });
    await clickInDialog('結果を送信');
    expect(openItem().getByText('証跡 調査メモ')).toBeInTheDocument();
  }
  await clickInDialog('担当表明を取り消す');
  author.unmount();

  visit('another-device', '調査者B');
  const available = openItem();
  expect(available.getByRole('button', { name: '詳細確認' })).toHaveAccessibleDescription('未着手');
  expect(available.queryByText('証跡 調査メモ')).toBeNull();
  expect(available.queryByText('片方のみ')).toBeNull();
  await clickInDialog('担当を表明');
  expect(openItem().getByText('担当者 調査者B')).toBeInTheDocument();
});

it('マスターの編集を選択欄に反映し、コネクト項目の有無を記録する', async () => {
  visit('author', '調査者A');
  fireEvent.click(screen.getByText('コネクト項目マスター'));
  fireEvent.click(screen.getByRole('button', { name: '基本設定・表示を編集' }));
  fireEvent.change(screen.getByLabelText('項目名'), { target: { value: '基本設定・表示切り替え' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '変更を保存' })));

  openItem('コネクト対応チェック');
  await clickInDialog('担当を表明');
  openItem('コネクト対応チェック');
  select('パーツ種別', 'スイッチ');
  select('パーツ種別のユーザー操作', 'アクセスのみ');
  select('基本設定・表示切り替え', 'なかった');
  await clickInDialog('結果を送信');
  expect(openItem('コネクト対応チェック').getByText('なかった')).toBeInTheDocument();
});

it('仮振り分けを変更して提出し、検証時に提出内容を確認できる', async () => {
  master.push({ id: 'existing-furniture', kind: 'category', label: '家具類' });
  const author = visit('author', '調査者A');
  fireEvent.click(screen.getByText('サブカテゴリー管理'));
  fireEvent.change(screen.getByLabelText('サブカテゴリー名'), { target: { value: '追加したカテゴリー' } });
  await act(async () => fireEvent.click(screen.getAllByRole('button', { name: '追加' })[1]!));
  const claim = openItem('カテゴリー確認');
  expect(claim.getByText('仮')).toBeInTheDocument();
  expect(claim.getByText('根拠 名称')).toBeInTheDocument();
  expect(claim.getByRole('button', { name: 'カテゴリー確認' })).toHaveAccessibleDescription('未着手');
  expect(records.size).toBe(0);
  await clickInDialog('担当を表明');
  const entry = openItem('カテゴリー確認');
  const suggestion = entry.getByRole('checkbox', { name: '家具類' });
  expect(suggestion).toBeChecked();
  expect(suggestion).toHaveAttribute('value', 'existing-furniture');
  fireEvent.click(suggestion);
  fireEvent.click(entry.getByRole('checkbox', { name: '追加したカテゴリー' }));
  await clickInDialog('結果を送信');
  author.unmount();

  visit('reviewer', '検証者B');
  const submitted = openItem('カテゴリー確認');
  expect(submitted.getByText('追加したカテゴリー')).toBeInTheDocument();
  expect(submitted.queryByText('仮')).toBeNull();
  expect(submitted.queryByText('家具類')).toBeNull();
  await clickInDialog('検証済みにする');
  const regularTable = within(screen.getByRole('region', { name: '調査項目の表' }));
  expect(regularTable.getByRole('row', { name: /^R-0001 / })).toHaveTextContent('検証済み');
});


it('実機64項目とマイン系3項目の有無を、ユーザー操作種別とは別に送信する', async () => {
  master = [...initialConnectItems];
  expect(Object.fromEntries(['基本設定', '送信条件', '受信後の動作', 'パーツ特殊項目'].map(
    (group) => [group, master.filter(({ label }) => label.startsWith(`${group}・`)).length],
  ))).toEqual({ 基本設定: 19, 送信条件: 23, 受信後の動作: 22, パーツ特殊項目: 3 });
  expect(new Set(master.map(({ id }) => id)).size).toBe(67);
  expect(master).toContainEqual({ id: 'basic-display', kind: 'connect', label: '基本設定・ビルドパーツの表示' });
  expect(master).toContainEqual({ id: 'special-mine-direction', kind: 'connect', label: 'パーツ特殊項目・マイン系の方向' });

  visit('author', '調査者A');
  openItem('コネクト対応チェック');
  await clickInDialog('担当を表明');
  const entry = openItem('コネクト対応チェック');
  const choices = within(entry.getByRole('group', { name: 'コネクトで設定できる項目' })).getAllByRole('combobox');
  expect(choices).toHaveLength(67);
  select('パーツ種別', 'スイッチ');
  select('パーツ種別のユーザー操作', '接触のみ');
  for (const choice of choices) fireEvent.change(choice, { target: { value: 'なかった' } });
  select('受信後の動作・ビルドパーツを表示する', 'あった');
  select('受信後の動作・メッセージを表示する', 'なかった');
  await clickInDialog('結果を送信');

  expect(records.get('R-0001-connect')).toMatchObject({
    state: '検証待ち',
    result: {
      operation: '接触のみ',
      options: master.map(({ id, label }) => ({ id, label, presence: id === 'receive-show' ? 'あった' : 'なかった' })),
    },
  });
});

it('旧マスターで報告した項目を保存時の名前と回答で表示し、検証できる', async () => {
  master = [...initialConnectItems];
  const result = {
    kind: 'コネクト対応チェック',
    partType: 'スイッチ',
    operation: 'アクセスのみ',
    options: [{ id: 'receive-display', label: '受信後の動作・表示／非表示', presence: 'あった' }],
  };
  records.set('R-0001-connect', researchRecordSchema.parse({
    state: '検証待ち',
    assignee: '調査者A',
    assigneeUid: 'author',
    date: '2026-11-29',
    evidence: '',
    result,
  }));

  visit('reviewer', '検証者B');
  const entry = openItem('コネクト対応チェック');
  expect(entry.getByText('受信後の動作・表示／非表示')).toBeInTheDocument();
  expect(entry.getByText('あった')).toBeInTheDocument();
  await clickInDialog('検証済みにする');
  expect(records.get('R-0001-connect')).toMatchObject({ state: '検証済み', result });
});

it.each([
  ['調査中', true],
  ['検証待ち', true],
  ['検証済み', false],
] as const)('管理者が他人の担当表明を取り消せるかを記録の状態で判定する（%s）', (state, allowed) => {
  const record = researchRecordSchema.parse({
    state, assignee: '調査者A', assigneeUid: 'author',
    result: { kind: '詳細確認', description: '', rotation: '対応', scale: '対応', color: '両方に対応' },
    evidence: '', date: '2026-11-29', verifier: '検証者B', verifierUid: 'reviewer',
  });
  const action = { kind: 'withdraw', id: 'R-0001', section: '詳細確認' } as const;
  expect(canWithdrawResearch(record, 'admin', true)).toBe(allowed);
  const withdraw = () => advanceResearch(record, action, 'admin', '2026-11-29', true);
  if (allowed) {
    expect(withdraw()).toBeUndefined();
  } else {
    expect(withdraw).toThrow();
  }
});

it('管理者は名前を登録せずに他人の担当表明を取り消せる', async () => {
  const key = researchKey({ id: 'R-0001', section: '詳細確認' });
  records.set(key, { state: '調査中', assignee: '調査者A', assigneeUid: 'author' });
  visit('admin', '', true);
  openItem();
  await clickInDialog('担当表明を取り消す');
  expect(records.has(key)).toBe(false);
  expect(openItem().queryByRole('button', { name: '担当を表明' })).not.toBeInTheDocument();
});
