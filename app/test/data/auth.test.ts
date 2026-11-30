import type { User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import {
  GuestStore,
  MemoryStore,
  assertCanCreateCloudSpace,
  canCreateCloudSpace,
  createSpace,
  executeLoginMigration,
  importGuestSpace,
  toAuthState,
  type AuthState,
  type GuestSpace,
} from '@/data';
import { makeTestPart } from './helpers';

const guestAuth: AuthState = { kind: 'guest' };
const anonAuth: AuthState = { kind: 'anonymous', uid: 'anon-1' };
const googleAuth: AuthState = {
  kind: 'google',
  uid: 'google-1',
  email: 'user@example.test',
  displayName: 'Test User',
};

describe('J3: 認証状態と新規スペース作成の制限', () => {
  it('toAuthState が Firebase User を guest / anonymous / google に変換する', () => {
    expect(toAuthState(null)).toEqual({ kind: 'guest' });
    expect(toAuthState({ uid: 'anon-1', isAnonymous: true } as unknown as User)).toEqual(anonAuth);
    expect(
      toAuthState({
        uid: 'google-1',
        isAnonymous: false,
        email: 'user@example.test',
        displayName: 'Test User',
        providerData: [{ providerId: 'google.com' }],
      } as unknown as User),
    ).toEqual(googleAuth);
  });

  it.each([true, false, 'true', undefined])('admin クレームが真偽値の true のときだけ管理者になる（%s）', (admin) => {
    const user = {
      uid: 'google-1', email: null, displayName: null, providerData: [{ providerId: 'google.com' }],
    } as User;
    const state = toAuthState(user, { signInProvider: 'google.com', claims: { admin } });
    expect(state.kind !== 'guest' && state.isAdmin === true).toBe(admin === true);
  });

  it('canCreateCloudSpace / assertCanCreateCloudSpace は Google と確認済みメールを許可する', () => {
    expect(canCreateCloudSpace(guestAuth)).toBe(false);
    expect(canCreateCloudSpace(anonAuth)).toBe(false);
    expect(canCreateCloudSpace(googleAuth)).toBe(true);
    expect(canCreateCloudSpace({ kind: 'email', uid: 'email-1', email: 'user@example.test', emailVerified: false })).toBe(false);
    expect(canCreateCloudSpace({ kind: 'email', uid: 'email-1', email: 'user@example.test', emailVerified: true })).toBe(true);

    expect(() => assertCanCreateCloudSpace(guestAuth)).toThrow('新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。');
    expect(() => assertCanCreateCloudSpace(anonAuth)).toThrow('新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。');
    expect(() => assertCanCreateCloudSpace(googleAuth)).not.toThrow();
  });

  it.each<[string, AuthState]>([
    ['guest', guestAuth],
    ['anonymous', anonAuth],
  ])('%s では createSpace / importGuestSpace / executeLoginMigration が Firestore 書き込み前に拒否される', async (_label, auth) => {
    const dummyDb = {} as Firestore;
    const guestSpace: GuestSpace = {
      id: 'local-space-1',
      name: 'ローカル作業',
      parts: new Map([['part-0', makeTestPart(0, { spaceId: 'local-space-1' })]]),
      memos: { '1': 'メモ' },
      trash: [],
      checks: {},
    };
    const store = new GuestStore(new MemoryStore());
    await store.load();
    await store.saveAll(guestSpace);

    await expect(createSpace(dummyDb, auth, '新規スペース')).rejects.toThrow(
      '新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。',
    );
    await expect(importGuestSpace(dummyDb, auth, guestSpace)).rejects.toThrow(
      '新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。',
    );
    await expect(executeLoginMigration(dummyDb, auth, store, 'import')).rejects.toThrow(
      '新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。',
    );
  });
});
