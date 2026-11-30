import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChannelBulkEditPanel } from '@/channels';
import {
  GuestStore,
  LocalDiffHistoryStore,
  MemoryStore,
  openGuestSpace,
  type Role,
} from '@/data';
import { ConnectType, CubeType, createPart, type Part } from '@/domain';
import { wrapHandleWithRole } from '@/preview/roleOverrideHandle';
import { useSpaceStore } from '@/stores/useSpaceStore';

async function setupChannelSession(role: Role) {
  const kv = new MemoryStore();
  const store = new GuestStore(kv);
  await store.load();

  const p1 = {
    ...createPart({ id: 'p1', spaceId: 's1', name: 'スイッチA', cubeType: CubeType.footSwitch, order: 'a' }),
    connects: {
      r1: { type: ConnectType.sendOn, channel: 1, label: '扉1', order: 'a' },
      r2: { type: ConnectType.show, channel: 2, label: '解除', order: 'b' },
    },
  };
  const p2 = {
    ...createPart({ id: 'p2', spaceId: 's1', name: '境界パーツ', cubeType: CubeType.commonOther, order: 'b' }),
    connects: {
      r3: { type: ConnectType.sendActionInteract, channel: 998, label: '', order: 'a' },
      r4: { type: ConnectType.show, channel: 999, label: '', order: 'b' },
    },
  };

  await store.saveAll({
    id: 's1',
    name: 'CH編集スペース',
    parts: new Map<string, Part>([
      ['p1', p1],
      ['p2', p2],
    ]),
    memos: {
      '1': '入口の開錠',
      '2': '既存の受信',
    },
    trash: [],
    checks: {},
  });

  const handle = wrapHandleWithRole(openGuestSpace(store, 's1'), role);
  await useSpaceStore.getState().openSession(handle, {
    queuePolicy: { delayMs: 0 },
    historyStorage: new LocalDiffHistoryStore(kv),
  });
}

describe('ChannelBulkEditPanel（論点 2・P08 一括操作）', () => {
  afterEach(() => {
    useSpaceStore.getState().closeSession();
  });

  it('シフトで統合警告とメモ衝突解決を表示し、確認後に適用して 1 回の Undo で戻せる', async () => {
    await setupChannelSession('owner');
    render(<ChannelBulkEditPanel onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('開始 CH'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('終了 CH'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('シフト量'), { target: { value: '1' } });

    expect(screen.getByRole('region', { name: 'チャンネル統合の警告' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'メモの衝突解決' })).toBeInTheDocument();

    // メモ衝突が未解決のままでは適用ボタンが無効
    const applyBtn = screen.getByRole('button', { name: /メモ衝突を解決してください/ });
    expect(applyBtn).toBeDisabled();

    // 「両方つなげる」を選択して衝突を解決
    fireEvent.click(screen.getByRole('button', { name: '両方つなげる' }));
    const readyBtn = screen.getByRole('button', { name: '変更を確認して適用' });
    expect(readyBtn).toBeEnabled();

    fireEvent.click(readyBtn);
    expect(await screen.findByText('チャンネル ID の一括変更を適用')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '変更を適用' }));

    await waitFor(() => {
      const content = useSpaceStore.getState().content;
      expect(content.parts.get('p1')!.connects['r1']!.channel).toBe(2);
      expect(content.memos['2']).toBe('入口の開錠 / 既存の受信');
      expect(content.memos['1']).toBeUndefined();
    });

    // 1回の Undo でチャンネルとメモが両方戻る（P08）
    await useSpaceStore.getState().undo()!.done;
    expect(useSpaceStore.getState().content.parts.get('p1')!.connects['r1']!.channel).toBe(1);
    expect(useSpaceStore.getState().content.memos['1']).toBe('入口の開錠');
    expect(useSpaceStore.getState().content.memos['2']).toBe('既存の受信');
  });

  it('1〜999 の丸め統合警告を表示し、番号置換タブで単一チャンネル置換ができる', async () => {
    await setupChannelSession('owner');
    render(<ChannelBulkEditPanel onClose={vi.fn()} />);

    // 998〜999 を +5 シフトすると丸め統合になる
    fireEvent.change(screen.getByLabelText('開始 CH'), { target: { value: '998' } });
    fireEvent.change(screen.getByLabelText('終了 CH'), { target: { value: '999' } });
    fireEvent.change(screen.getByLabelText('シフト量'), { target: { value: '5' } });
    expect(screen.getByText('1〜999 丸め統合')).toBeInTheDocument();

    // 番号置換タブへ切り替え（Radix Tabs は mouseDown で切替）
    const replaceTab = screen.getByRole('tab', { name: '番号置換' });
    fireEvent.mouseDown(replaceTab, { button: 0, ctrlKey: false });
    fireEvent.click(replaceTab);

    fireEvent.change(screen.getByLabelText('変更元 CH'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('変更先 CH'), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: '変更を確認して適用' }));
    fireEvent.click(await screen.findByRole('button', { name: '変更を適用' }));

    await waitFor(() => {
      const content = useSpaceStore.getState().content;
      expect(content.parts.get('p1')!.connects['r1']!.channel).toBe(50);
      expect(content.memos['50']).toBe('入口の開錠');
    });
  });

  it('閲覧者（viewer）では変更を禁止し適用ボタンを無効化する', async () => {
    await setupChannelSession('viewer');
    render(<ChannelBulkEditPanel onClose={vi.fn()} />);

    expect(screen.getByText('閲覧専用のためチャンネル ID は変更できません')).toBeInTheDocument();
    expect(screen.getByLabelText('開始 CH')).toBeDisabled();
    expect(screen.getByRole('button', { name: '変更を確認して適用' })).toBeDisabled();
  });
});
