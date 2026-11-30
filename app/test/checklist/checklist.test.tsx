import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WiringChecklistPanel, formatWiringSummary } from '@/checklist';
import { ChecklistController, checkKey, type CheckMap, type CheckStorage } from '@/data';
import { ConnectType, CubeType, createPart, type Part } from '@/domain';

function makeParts(): Part[] {
  const p1 = createPart({ id: 'p1', spaceId: 's', name: '入口スイッチ', cubeType: CubeType.footSwitch, order: 'a' });
  const p2 = createPart({ id: 'p2', spaceId: 's', name: 'ドア', cubeType: CubeType.commonOther, order: 'b' });
  return [
    {
      ...p1,
      connects: {
        r1: { type: ConnectType.sendOn, channel: 1, label: '開錠', order: 'a' },
      },
    },
    {
      ...p2,
      connects: {
        r2: { type: ConnectType.show, channel: 1, label: '開く', order: 'a' },
        r3: { type: ConnectType.sendActionInteract, channel: 2, label: '完了通知', order: 'b' },
      },
    },
  ];
}

describe('WiringChecklistPanel (P09 / J7・案A)', () => {
  it('チャンネル順とパーツ順の切り替え、未完了フィルタ、進捗率表示が動く', () => {
    const parts = makeParts();
    const checked: CheckMap = {
      [checkKey('p1', 'r1')]: true,
    };

    render(
      <WiringChecklistPanel
        spaceName="テスト空間"
        parts={parts}
        memos={{ '1': '入口導線' }}
        checked={checked}
        canEdit={true}
        onToggle={vi.fn()}
        onSetMany={vi.fn()}
        onSaveMemo={vi.fn()}
        onFocusChannel={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('1 / 3 (33%)')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '配線チェック完了率' })).toHaveAttribute('aria-valuenow', '33');
    expect(screen.getByText('入口導線')).toBeInTheDocument();

    // パーツ順タブへ切り替え（Radix Tabs は mouseDown で選択を発火する）
    const partTab = screen.getByRole('tab', { name: 'パーツ順' });
    fireEvent.mouseDown(partTab, { button: 0, ctrlKey: false });
    fireEvent.click(partTab);
    expect(screen.getByText('フットスイッチ')).toBeInTheDocument();

    // 未完了のみフィルタで完了済みの p1/r1 を隠す
    fireEvent.click(screen.getByRole('button', { name: '未完了のみ' }));
    expect(screen.queryByText('入口スイッチ')).not.toBeInTheDocument();
    expect(screen.getByText('ドア')).toBeInTheDocument();
  });

  it('オーナー・編集者では個別トグルと一括操作が ChecklistController 経由で保存される', async () => {
    const saved: CheckMap[] = [];
    const storage: CheckStorage = {
      load: async () => ({}),
      save: async (next) => {
        saved.push({ ...next });
      },
    };
    const ctrl = new ChecklistController(storage, {
      canEdit: () => true,
      policy: { delayMs: 0 },
    });
    await ctrl.load();

    const parts = makeParts();
    const { rerender } = render(
      <WiringChecklistPanel
        spaceName="テスト空間"
        parts={parts}
        memos={{}}
        checked={ctrl.state()}
        canEdit={true}
        onToggle={(partId, rowId) => ctrl.toggle(partId, rowId)}
        onSetMany={(entries) => ctrl.setMany(entries)}
        onSaveMemo={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(3);
    fireEvent.click(checkboxes[0]!);
    await ctrl.settle();

    expect(ctrl.isChecked('p1', 'r1')).toBe(true);
    expect(saved.length).toBeGreaterThanOrEqual(1);

    rerender(
      <WiringChecklistPanel
        spaceName="テスト空間"
        parts={parts}
        memos={{}}
        checked={ctrl.state()}
        canEdit={true}
        onToggle={(partId, rowId) => ctrl.toggle(partId, rowId)}
        onSetMany={(entries) => ctrl.setMany(entries)}
        onSaveMemo={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('1 / 3 (33%)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'すべて完了' }));
    await ctrl.settle();
    expect(ctrl.isChecked('p2', 'r2')).toBe(true);
    expect(ctrl.isChecked('p2', 'r3')).toBe(true);
    ctrl.close();
  });

  it('閲覧者（viewer）ではチェックボックス無効・一括ボタン非表示・一覧コピーのみ利用可能', async () => {
    const parts = makeParts();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const onToggle = vi.fn();
    render(
      <WiringChecklistPanel
        spaceName="共有空間"
        parts={parts}
        memos={{ '1': '入口導線' }}
        checked={{ [checkKey('p1', 'r1')]: true }}
        canEdit={false}
        onToggle={onToggle}
        onSetMany={vi.fn()}
        onSaveMemo={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('閲覧専用のためチェック状態は変更できません')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'すべて完了' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'すべて解除' })).not.toBeInTheDocument();

    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeDisabled();
      fireEvent.click(box);
    }
    expect(onToggle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '一覧をコピー' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0]![0] as string;
    expect(copied).toContain('=== 配線チェックリスト (共有空間) ===');
    expect(copied).toContain('[済] [送信] 送信: オンになる時 (開錠) -> CH 001 [入口導線]');
    expect(copied).toContain('[未] [受信] 動作: 表示する (表示ON) (開く) -> CH 001 [入口導線]');
  });

  it('formatWiringSummary は絵文字を含まず空スペースでも説明行を返す', () => {
    const summary = formatWiringSummary('', [], {}, {});
    expect(summary).toContain('配線が登録されていません');
    expect(/[\u{1F300}-\u{1FAFF}]/u.test(summary)).toBe(false);
  });
});
