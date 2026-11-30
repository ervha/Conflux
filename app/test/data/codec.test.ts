import { describe, expect, it } from 'vitest';
import { decodePartFromFirestore, encodePartForFirestore } from '@/data/codec';
import { makeTestPart } from './helpers';

describe('Firestore の送受信フラグ', () => {
  it.each([
    ['旧項目のみ', { initialDisabled: true }, false],
    ['新項目のみ', { isConnectEnabled: true }, true],
    ['両方あるときは新項目を優先', { isConnectEnabled: false, initialDisabled: false }, false],
  ] as const)('%s の文書を読み、新項目のみを保存する', (_, flags, expected) => {
    const part = makeTestPart(0);
    const stored = encodePartForFirestore(part);
    delete stored.isConnectEnabled;

    const decoded = decodePartFromFirestore(part.spaceId, part.id, { ...stored, ...flags });
    expect(decoded).toMatchObject({ kind: 'ok', part: { isConnectEnabled: expected } });
    if (decoded.kind !== 'ok') return;

    const writes = encodePartForFirestore(decoded.part);
    expect(writes.isConnectEnabled).toBe(expected);
    expect(writes).not.toHaveProperty('initialDisabled');
  });
});
