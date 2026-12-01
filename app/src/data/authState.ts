type SignedInAuth =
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

export type AuthState =
  | { readonly kind: 'guest' }
  | (SignedInAuth & { readonly isAdmin?: true });

export type CloudCreator =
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
