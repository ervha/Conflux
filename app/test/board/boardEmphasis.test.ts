import { describe, expect, it } from 'vitest';
import { partSelectionEmphasis } from '@/board/boardEmphasis';

const edges = [
  { id: 'incoming', source: 'sender', target: 'selected' },
  { id: 'outgoing', source: 'selected', target: 'receiver' },
  { id: 'other', source: 'receiver', target: 'other' },
];

describe('partSelectionEmphasis', () => {
  it('選択したパーツの送受信配線とその相手を強調する', () => {
    expect(partSelectionEmphasis(['selected'], edges)).toEqual({
      partIds: new Set(['selected', 'sender', 'receiver']),
      wireIds: new Set(['incoming', 'outgoing']),
    });
  });

  it('複数選択と未接続のパーツを含める', () => {
    expect(partSelectionEmphasis(['selected', 'other', 'isolated'], edges)).toEqual({
      partIds: new Set(['selected', 'other', 'isolated', 'sender', 'receiver']),
      wireIds: new Set(['incoming', 'outgoing', 'other']),
    });
  });

  it('選択がなければ通常表示に戻る', () => {
    expect(partSelectionEmphasis([], edges)).toBeNull();
  });
});
