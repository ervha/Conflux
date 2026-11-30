import { FirebaseError } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  type Auth,
} from 'firebase/auth';
import { toAuthState, type AuthState } from './auth';

export interface EmailCredentials {
  readonly email: string;
  readonly password: string;
}

export interface EmailAuth {
  signIn(credentials: EmailCredentials): Promise<AuthState>;
  register(credentials: EmailCredentials): Promise<boolean>;
  resetPassword(email: string): Promise<void>;
  resendVerification(): Promise<void>;
  refresh(): Promise<AuthState>;
}

export function createEmailAuth(auth: Auth, publish: (state: AuthState) => void): EmailAuth {
  return {
    async signIn({ email, password }) {
      const { user } = await signInWithEmailAndPassword(auth, email, password);
      const next = toAuthState(user, EmailAuthProvider.PROVIDER_ID);
      publish(next);
      return next;
    },
    async register({ email, password }) {
      const current = auth.currentUser;
      if (current && !current.isAnonymous) throw new Error('ログイン中です。');
      // Firebase 13 の password リンクは、メール列挙保護に対応した accounts:signUp を使う。
      const { user } = current
        ? await linkWithCredential(current, EmailAuthProvider.credential(email, password))
        : await createUserWithEmailAndPassword(auth, email, password);
      publish(toAuthState(user, EmailAuthProvider.PROVIDER_ID));
      try {
        await sendEmailVerification(user);
        return true;
      } catch {
        return false;
      }
    },
    async resetPassword(email) {
      try {
        await sendPasswordResetEmail(auth, email);
      } catch (error) {
        if (!(error instanceof FirebaseError) || error.code !== 'auth/user-not-found') throw error;
      }
    },
    async resendVerification() {
      const user = auth.currentUser;
      if (!user || user.isAnonymous) throw new Error('ログインが必要です。');
      await sendEmailVerification(user);
    },
    async refresh() {
      const user = auth.currentUser;
      if (!user) return toAuthState(null);
      await reload(user);
      const token = await user.getIdTokenResult(true);
      if (auth.currentUser !== user) throw new Error('ログイン状態が変わりました。');
      const next = toAuthState(user, token.signInProvider);
      publish(next);
      return next;
    },
  };
}
