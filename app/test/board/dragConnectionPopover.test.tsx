import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DragConnectionPopover } from '@/board/DragConnectionPopover';
import { ConnectType, CubeType } from '@/domain';
import { makeTestPart } from '../data/helpers';

const senderFixture = makeTestPart(0, { rowCount: 2, channel: 4 });
const sender = {
  ...senderFixture,
  connects: {
    ...senderFixture.connects,
    'row-0-1': { type: ConnectType.sendOff, channel: 5, label: '停止', order: 'z' },
  },
};
const receiver = makeTestPart(1, { cubeType: CubeType.commonOther, channel: 9 });
const parts = new Map([[sender.id, sender], [receiver.id, receiver]]);

function openPopover(sourcePartId: string, targetPartId: string, sourceRowId: string | null = null) {
  const onConnect = vi.fn(() => true);
  render(<DragConnectionPopover
    drop={{ x: 50, y: 50, request: { sourcePartId, targetPartId, sourceRowId } }}
    parts={parts}
    onClose={vi.fn()}
    onConnect={onConnect}
  />);
  return { onConnect, dialog: within(screen.getByRole('dialog', { name: '接続の確認' })) };
}

describe('接続の確認', () => {
  it('送信上限では既存行を選択でき、使用済みの受信種別は候補に出さない', () => {
    const { onConnect, dialog } = openPopover(sender.id, receiver.id);
    const channels = dialog.getByRole('combobox', { name: '共有するチャンネル' });
    expect(channels).toHaveValue('0');
    const receive = dialog.getByRole('combobox', { name: '受信種別' });
    expect(within(receive).getAllByRole('option').map((option) => option.getAttribute('value')))
      .not.toContain(ConnectType.show);

    fireEvent.change(channels, { target: { value: '1' } });
    fireEvent.change(dialog.getByRole('combobox', { name: '受信種別' }), { target: { value: ConnectType.enable } });
    fireEvent.click(dialog.getByRole('button', { name: '接続' }));
    expect(onConnect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'connectParts',
      request: { sourcePartId: sender.id, sourceRowId: 'row-0-1', targetPartId: receiver.id },
      sourceType: ConnectType.sendOff,
      targetType: ConnectType.enable,
      label: '',
    }));
  });

  it('送信できない向きの理由を示し、入れ替えると逆向きの候補を出す', () => {
    const { dialog, onConnect } = openPopover(receiver.id, sender.id);
    expect(dialog.getByRole('alert')).toHaveTextContent('送信側のパーツに追加できる送信種別がありません');
    expect(dialog.queryByRole('button', { name: '接続' })).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: '送受信を入れ替え' }));
    expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: '接続' }));
    expect(onConnect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      request: { sourcePartId: sender.id, sourceRowId: 'row-0-0', targetPartId: receiver.id },
    }));
  });

  it('自己接続では理由を表示して確定できない', () => {
    const { dialog } = openPopover(sender.id, sender.id, 'row-0-0');
    expect(dialog.getByRole('alert')).toHaveTextContent('同じパーツには接続できません');
    expect(dialog.queryByRole('button', { name: '接続' })).not.toBeInTheDocument();
  });
});
