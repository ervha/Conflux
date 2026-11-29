import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { ResearchPage } from '@/research/ResearchPage';
import { buildResearchItems } from '@/research/researchItems';
import { saveResearchName } from '@/research/researchName';
import {
  advanceResearch, type MasterItem, type ResearchRecord, type ResearchRecords,
} from '@/research/researchRecords';
import type { ResearchStore } from '@/research/researchStore';

const items = buildResearchItems([
  { ids: { 詳細確認: 'R-0001', コネクト対応チェック: 'R-0002', カテゴリー確認: 'C-0001' }, name: 'テストパーツ', src: ['GPショップ'], detailConfirmed: true },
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

function visit(uid: string, name: string) {
  saveResearchName(name);
  let publishRecords: (next: ResearchRecords) => void;
  let publishMaster: (next: readonly MasterItem[]) => void;
  const store: ResearchStore = {
    uid,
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
      const record = advanceResearch(records.get(action.id), action, uid, '2026-11-29');
      records = new Map(records).set(action.id, record);
      publishRecords(records);
    },
    async saveMaster(item) {
      master = [...master.filter(({ id }) => id !== item.id), item];
      publishMaster(master);
    },
  };
  return render(<ResearchPage items={items} store={store} />);
}

function openItem(id: string) {
  fireEvent.click(screen.getByRole('row', { name: new RegExp(`^${id} `) }));
  return within(screen.getByRole('dialog', { name: 'テストパーツ' }));
}

async function clickInDialog(name: string) {
  await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name })));
}

function select(label: string, value: string) {
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(label), { target: { value } });
}

it('行から担当表明・属性の結果送信を行い、別の名前で検証すると進捗と集計を更新する', async () => {
  const author = visit('author', '調査者A');
  const claim = openItem('R-0001');
  expect(claim.queryByLabelText('回転')).toBeNull();
  await clickInDialog('担当を表明');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('row', { name: /^R-0001 / })).toHaveTextContent('調査中');

  const entry = openItem('R-0001');
  expect(entry.queryByRole('textbox', { name: '説明文・従来の属性' })).toBeNull();
  expect(entry.getByText('説明文・従来の属性は確認済み')).toBeInTheDocument();
  select('回転', '対応');
  select('スケール', '非対応');
  select('カラー', '片方のみ');
  await clickInDialog('結果を送信');
  expect(screen.getByRole('row', { name: /^R-0001 / })).toHaveTextContent('片方のみ');
  expect(openItem('R-0001').queryByRole('button', { name: '検証済みにする' })).toBeNull();
  author.unmount();

  const sameName = visit('another-device', '調査者A');
  expect(openItem('R-0001').queryByRole('button', { name: '検証済みにする' })).toBeNull();
  sameName.unmount();
  visit('another-device', '検証者B');
  expect(openItem('R-0001').getByText('片方のみ')).toBeInTheDocument();
  await clickInDialog('検証済みにする');
  expect(screen.getByText(/回転・スケール・カラー 検証済み 1 \/ 1 件/)).toBeInTheDocument();
  expect(screen.getByRole('row', { name: '検証者B 1 0 1' })).toBeInTheDocument();
});

it('マスターの編集を選択欄に反映し、コネクト項目の有無を記録する', async () => {
  visit('author', '調査者A');
  fireEvent.click(screen.getByText('コネクト項目マスター'));
  fireEvent.click(screen.getByRole('button', { name: '基本設定・表示を編集' }));
  fireEvent.change(screen.getByLabelText('項目名'), { target: { value: '基本設定・表示切り替え' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '変更を保存' })));

  openItem('R-0002');
  await clickInDialog('担当を表明');
  openItem('R-0002');
  select('パーツ種別', 'スイッチ');
  select('パーツ種別のユーザー操作', 'アクセスのみ');
  select('基本設定・表示切り替え', 'なかった');
  await clickInDialog('結果を送信');
  expect(openItem('R-0002').getByText('なかった')).toBeInTheDocument();
});

it('カテゴリーを登録して割り当て、検証時に割り当てを確認できる', async () => {
  const author = visit('author', '調査者A');
  fireEvent.click(screen.getByText('カテゴリー管理'));
  fireEvent.change(screen.getByLabelText('カテゴリー名'), { target: { value: '追加したカテゴリー' } });
  await act(async () => fireEvent.click(screen.getAllByRole('button', { name: '追加' })[1]!));
  openItem('C-0001');
  await clickInDialog('担当を表明');
  const entry = openItem('C-0001');
  fireEvent.click(entry.getByRole('checkbox', { name: '追加したカテゴリー' }));
  await clickInDialog('結果を送信');
  author.unmount();

  visit('reviewer', '検証者B');
  expect(openItem('C-0001').getByText('追加したカテゴリー')).toBeInTheDocument();
  await clickInDialog('検証済みにする');
  expect(screen.getByRole('row', { name: /^C-0001 / })).toHaveTextContent('検証済み');
});
