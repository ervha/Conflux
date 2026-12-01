import { applyActionCode, confirmPasswordReset, signOut } from 'firebase/auth';
import { collection, doc, getDocs, setDoc, serverTimestamp } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import { createSpace, randomToken, spaceDocRef } from '@/data';
import { createEmailAuth } from '@/data/emailAuth';
import { MemoryStore } from '@/data/guest/localStore';
import { templateSchema } from '@/templates/schema';
import { createPersonalTemplateStorage } from '@/templates/personalStorage';
import { authorize } from '../../mcp-server/src/authorization';
import { AUTH_PORT, createEmuClient, HOST, makeEmuPart, PROJECT_ID } from './emulator';

const password = 'test-password-123';

async function actionCode(email: string, requestType: 'VERIFY_EMAIL' | 'PASSWORD_RESET'): Promise<string> {
  const response = await fetch(`http://${HOST}:${AUTH_PORT}/emulator/v1/projects/${PROJECT_ID}/oobCodes`);
  if (!response.ok) throw new Error('認証エミュレータの確認コードを取得できませんでした。');
  const { oobCodes }: { oobCodes: { email: string; requestType: string; oobCode: string }[] } = await response.json();
  const code = oobCodes.find((item) => item.email === email && item.requestType === requestType);
  if (!code) throw new Error('確認コードが発行されていません。');
  return code.oobCode;
}

describe('メール／パスワード認証', () => {
  it('登録、メール確認と権限の更新、パスワード再設定、再ログインができる', async () => {
    const client = await createEmuClient('email-register', { signIn: false });
    const publish = vi.fn();
    const emailAuth = createEmailAuth(client.auth, publish);
    const email = `register-${randomToken()}@example.test`;
    try {
      await expect(emailAuth.register({ email, password })).resolves.toBe(true);
      expect(publish).toHaveBeenCalledWith(expect.objectContaining({ kind: 'email', emailVerified: false }));
      const uid = client.auth.currentUser!.uid;
      const writeSpace = () => setDoc(spaceDocRef(client.db, randomToken()), {
        name: 'メール認可', ownerUid: uid, state: 'ready', deletedAt: null, rev: 1,
        updatedBy: uid, updatedAt: serverTimestamp(), createdAt: serverTimestamp(),
      });
      for (const kind of ['create-space', 'import-space'] as const) {
        expect(authorize({ auth: client.authState(), operation: { kind, ownerUid: uid } })).toBe(false);
      }
      await expect(writeSpace()).rejects.toMatchObject({ code: 'permission-denied' });

      const kv = new MemoryStore();
      const draft = {
        name: 'ひな形', description: '', tags: [],
        template: templateSchema.parse({ parts: [makeEmuPart(0)], memos: {} }),
      };
      const local = createPersonalTemplateStorage(client.db, kv, client.authState());
      const localId = await local.save(draft);
      const templates = collection(client.db, 'users', uid, 'templates');
      await expect(setDoc(doc(templates), {
        ...draft, createdBy: uid, createdAt: serverTimestamp(), updatedBy: uid, updatedAt: serverTimestamp(),
      })).rejects.toMatchObject({ code: 'permission-denied' });
      await expect(getDocs(templates)).rejects.toMatchObject({ code: 'permission-denied' });

      await applyActionCode(client.auth, await actionCode(email, 'VERIFY_EMAIL'));
      const verified = await emailAuth.refresh();
      expect(verified).toMatchObject({ kind: 'email', emailVerified: true, uid });
      for (const kind of ['create-space', 'import-space'] as const) {
        expect(authorize({ auth: verified, operation: { kind, ownerUid: uid } })).toBe(true);
      }
      await expect(writeSpace()).resolves.toBeUndefined();
      await expect(createSpace(client.db, verified, '確認済み')).resolves.toEqual(expect.any(String));
      const cloud = createPersonalTemplateStorage(client.db, kv, verified);
      expect(await cloud.list()).toEqual([]);
      const cloudId = await cloud.save(draft);
      expect(await cloud.load(cloudId)).toMatchObject({ ...draft, createdBy: uid, updatedBy: uid });
      expect((await getDocs(templates)).docs.map(({ id }) => id)).toEqual([cloudId]);
      expect(await local.load(localId)).toMatchObject(draft);

      await signOut(client.auth);
      await expect(emailAuth.resetPassword('unknown@example.test')).resolves.toBeUndefined();
      await emailAuth.resetPassword(email);
      const newPassword = 'new-test-password-123';
      await confirmPasswordReset(client.auth, await actionCode(email, 'PASSWORD_RESET'), newPassword);
      await expect(emailAuth.signIn({ email, password })).rejects.toThrow();
      await expect(emailAuth.signIn({ email, password: newPassword })).resolves.toMatchObject({ uid });
    } finally {
      await client.dispose();
    }
  });

  it('Google と競合しても匿名セッションを維持し、別のメールなら同じ UID に引き継げる', async () => {
    const guest = await createEmuClient('email-link');
    const google = await createEmuClient('email-conflict', { user: `google-${randomToken()}` });
    const emailAuth = createEmailAuth(guest.auth, vi.fn());
    try {
      const googleEmail = google.auth.currentUser!.email!;
      await expect(emailAuth.register({ email: googleEmail, password })).rejects.toThrow();
      expect(guest.authState()).toEqual({ kind: 'anonymous', uid: guest.uid });

      const email = `link-${randomToken()}@example.test`;
      await expect(emailAuth.register({ email, password })).resolves.toBe(true);
      expect(guest.authState()).toMatchObject({ kind: 'email', uid: guest.uid });
      await applyActionCode(guest.auth, await actionCode(email, 'VERIFY_EMAIL'));
      const verified = await emailAuth.refresh();
      await expect(createSpace(guest.db, verified, '引き継ぎ後')).resolves.toEqual(expect.any(String));

      await signOut(guest.auth);
      await expect(emailAuth.signIn({ email, password })).resolves.toMatchObject({ uid: guest.uid });
    } finally {
      await Promise.all([guest.dispose(), google.dispose()]);
    }
  });
});
