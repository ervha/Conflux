// 認証状態、クラウドスペース作成権限、Google 認証とログアウトを扱う。
import type { FirebaseError } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  getRedirectResult,
  linkWithCredential,
  linkWithPopup,
  linkWithRedirect,
  onAuthStateChanged,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type AuthCredential,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate, type Firestore } from 'firebase/firestore';
import type { DiffHistoryStorage } from './diffHistory';

export type AuthState =
  | { readonly kind: 'guest' }
  | { readonly kind: 'anonymous'; readonly uid: string }
  | {
      readonly kind: 'google';
      readonly uid: string;
      readonly email: string | null;
      readonly displayName: string | null;
    }
  | {
      readonly kind: 'email';
      readonly uid: string;
      readonly email: string | null;
      readonly emailVerified: boolean;
    };

type CloudCreator =
  | Extract<AuthState, { kind: 'google' }>
  | (Extract<AuthState, { kind: 'email' }> & { readonly emailVerified: true });

export function canCreateCloudSpace(auth: AuthState): auth is CloudCreator {
  return auth.kind === 'google' || (auth.kind === 'email' && auth.emailVerified);
}

export function assertCanCreateCloudSpace(auth: AuthState): asserts auth is CloudCreator {
  if (!canCreateCloudSpace(auth)) {
    throw new Error('新規クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です。');
  }
}

export function toAuthState(user: User | null, signInProvider?: string | null): AuthState {
  if (!user) return { kind: 'guest' };
  if (user.isAnonymous) return { kind: 'anonymous', uid: user.uid };
  const providers = user.providerData.map(({ providerId }) => providerId);
  const provider = signInProvider ?? (
    providers.includes(GoogleAuthProvider.PROVIDER_ID) ? GoogleAuthProvider.PROVIDER_ID : providers[0]
  );
  if (provider === EmailAuthProvider.PROVIDER_ID) {
    return { kind: 'email', uid: user.uid, email: user.email, emailVerified: user.emailVerified };
  }
  return {
    kind: 'google',
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
  };
}

export function observeAuth(auth: Auth, listener: (state: AuthState) => void): Unsubscribe {
  let active = true;
  const unsubscribe = onAuthStateChanged(auth, (user) => {
    const providers = user?.providerData.map(({ providerId }) => providerId);
    if (!user || !providers?.includes(GoogleAuthProvider.PROVIDER_ID) || !providers.includes(EmailAuthProvider.PROVIDER_ID)) {
      listener(toAuthState(user));
      return;
    }

    const publish = (signInProvider: string | null) => {
      if (active && auth.currentUser === user) listener(toAuthState(user, signInProvider));
    };
    void user.getIdTokenResult().then(
      (token) => publish(token.signInProvider),
      () => publish(EmailAuthProvider.PROVIDER_ID),
    );
  });
  return () => {
    active = false;
    unsubscribe();
  };
}

export async function signInAnonymous(auth: Auth): Promise<AuthState> {
  const credential = await signInAnonymously(auth);
  return toAuthState(credential.user);
}

export async function signInWithGooglePopup(auth: Auth): Promise<AuthState> {
  const provider = new GoogleAuthProvider();
  const credential = await signInWithPopup(auth, provider);
  return toAuthState(credential.user);
}

export async function signInWithGoogleRedirect(auth: Auth): Promise<void> {
  const provider = new GoogleAuthProvider();
  await signInWithRedirect(auth, provider);
}

export async function getGoogleRedirectResult(auth: Auth): Promise<AuthState | null> {
  const credential = await getRedirectResult(auth);
  return credential ? toAuthState(credential.user) : null;
}

export type LinkResult =
  | { readonly status: 'linked'; readonly auth: AuthState }
  | { readonly status: 'already-in-use'; readonly anonymousUid: string; readonly error: unknown };

function isCredentialAlreadyInUse(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'auth/credential-already-in-use';
}

export async function linkAnonymousWithCredential(auth: Auth, credential: AuthCredential): Promise<LinkResult> {
  const user = auth.currentUser;
  if (!user) throw new Error('未ログインのまま紐付けはできません。');
  if (!user.isAnonymous) {
    return { status: 'linked', auth: toAuthState(user) };
  }
  const anonymousUid = user.uid;
  try {
    const linked = await linkWithCredential(user, credential);
    await linked.user.getIdToken(true);
    return { status: 'linked', auth: toAuthState(linked.user) };
  } catch (error) {
    if (isCredentialAlreadyInUse(error)) {
      return { status: 'already-in-use', anonymousUid, error };
    }
    throw error;
  }
}

export async function linkAnonymousWithGooglePopup(auth: Auth): Promise<LinkResult> {
  const user = auth.currentUser;
  if (!user) throw new Error('未ログインのまま紐付けはできません。');
  if (!user.isAnonymous) {
    return { status: 'linked', auth: toAuthState(user) };
  }
  const anonymousUid = user.uid;
  const provider = new GoogleAuthProvider();
  try {
    const linked = await linkWithPopup(user, provider);
    await linked.user.getIdToken(true);
    return { status: 'linked', auth: toAuthState(linked.user) };
  } catch (error) {
    if (isCredentialAlreadyInUse(error)) {
      return { status: 'already-in-use', anonymousUid, error };
    }
    throw error;
  }
}

export function isPopupBlockedError(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'auth/popup-blocked';
}

export function isPopupCancelledError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
}

export async function linkAnonymousWithGoogleRedirect(auth: Auth): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('未ログインのまま紐付けはできません。');
  if (!user.isAnonymous) return;
  const provider = new GoogleAuthProvider();
  await linkWithRedirect(user, provider);
}

/**
 * 匿名→Google 紐付けで auth/credential-already-in-use が起きたとき、
 * 可能な限りエラー内の資格情報を使って既存の Google アカウントへログインし直す（P12）。
 */
export async function signInWithAlreadyInUseError(auth: Auth, error: unknown): Promise<AuthState> {
  if (error && typeof error === 'object' && 'code' in error) {
    const credential = GoogleAuthProvider.credentialFromError(error as FirebaseError);
    if (credential) {
      const signed = await signInWithCredential(auth, credential);
      return toAuthState(signed.user);
    }
  }
  return signInWithGooglePopup(auth);
}

/** ログアウト時に Firestore の永続キャッシュとクラウド由来差分履歴を消す（共有端末で前の人のデータを残さない、P12）。 */
export async function signOutAndClearCache(
  auth: Auth,
  db: Firestore,
  historyStorage?: DiffHistoryStorage,
): Promise<void> {
  await signOut(auth);
  if (historyStorage) {
    await historyStorage.clearBySource('cloud');
  }
  await terminate(db);
  try {
    await clearIndexedDbPersistence(db);
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    // メモリキャッシュ使用時や他タブが開いている場合以外はそのまま失敗を伝える。
    if (code !== 'unimplemented' && code !== 'failed-precondition') throw error;
  }
}
