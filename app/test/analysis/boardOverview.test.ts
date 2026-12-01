import { describe, expect, it } from 'vitest';
import { boardOverview } from '@/board/boardOverview';
import { ConnectType } from '@/domain';
import { p } from './helpers';

describe('boardOverview', () => {
  it('空の盤面を集計する', () => {
    expect(boardOverview([])).toEqual({ partCount: 0, connectedCount: 0, unconnectedCount: 0, channels: [] });
  });

  it('重複行をまとめ、送受信の有無でチャンネルを分類する', () => {
    const parts = [
      p('a', [[ConnectType.sendOn, 10], [ConnectType.sendOff, 10], [ConnectType.show, 2]]),
      p('b', [[ConnectType.show, 10], [ConnectType.sendOn, 3], [ConnectType.sendOff, 3]]),
      p('c', []),
    ];
    expect(boardOverview(parts)).toEqual({ partCount: 3, connectedCount: 1, unconnectedCount: 2, channels: [2, 3, 10] });
    expect(boardOverview(parts.slice(1))).toEqual({ partCount: 2, connectedCount: 0, unconnectedCount: 2, channels: [3, 10] });
  });
});
