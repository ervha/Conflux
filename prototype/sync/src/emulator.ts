// ローカルの Firebase Emulator Suite にだけ接続するクライアントを作る。
// プロジェクト ID は demo- で固定する。demo- のプロジェクトは、実在のプロジェクトを持たないため、
// 接続先の設定を誤っても本番には届かない。lib/firebase_options.dart は読まない。
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator, inMemoryPersistence, initializeAuth, signInWithCredential, signInAnonymously,
  GoogleAuthProvider, type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator, initializeFirestore, memoryLocalCache, setLogLevel, terminate,
  type Firestore,
} from 'firebase/firestore';

export const PROJECT_ID = 'demo-connect-sync';
export const HOST = '127.0.0.1';
export const FIRESTORE_PORT = 8089;
export const AUTH_PORT = 9099;

// 権限エラーなどは各テストで扱うので、SDK の警告は出さない。
setLogLevel('silent');

export interface Client {
  name: string;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  uid: string;
  dispose(): Promise<void>;
}

let serial = 0;

export interface ClientOptions {
  /** 同じ名前を渡すと、同じ利用者として別の端末からログインできる。省略すると匿名ログイン。 */
  user?: string;
  /** 遅延プロキシを経由する場合のポート。 */
  firestorePort?: number;
  signIn?: boolean;
}

export function googleCredential(user: string) {
  // 認証エミュレータは、署名のない JSON を Google の ID トークンとして受け付ける。
  return GoogleAuthProvider.credential(
    JSON.stringify({ sub: `sub-${user}`, email: `${user}@example.test`, email_verified: true }),
  );
}

export async function createClient(name: string, options: ClientOptions = {}): Promise<Client> {
  const app = initializeApp(
    { projectId: PROJECT_ID, apiKey: 'demo-api-key', authDomain: `${PROJECT_ID}.firebaseapp.com` },
    `${name}-${++serial}`,
  );
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, `http://${HOST}:${AUTH_PORT}`, { disableWarnings: true });
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  connectFirestoreEmulator(db, HOST, options.firestorePort ?? FIRESTORE_PORT);

  if (options.signIn !== false) {
    if (options.user) await signInWithCredential(auth, googleCredential(options.user));
    else await signInAnonymously(auth);
  }

  return {
    name, app, auth, db,
    uid: auth.currentUser?.uid ?? '',
    async dispose() {
      await terminate(db);
      await deleteApp(app);
    },
  };
}

export async function clearEmulatorData(): Promise<void> {
  const urls = [
    `http://${HOST}:${FIRESTORE_PORT}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    `http://${HOST}:${AUTH_PORT}/emulator/v1/projects/${PROJECT_ID}/accounts`,
  ];
  for (const url of urls) {
    // 直前の接続が残っていると、消去が一度だけ失敗することがある。
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url, { method: 'DELETE' });
      if (res.ok) break;
      if (attempt === 5) throw new Error(`emulator reset failed: ${res.status} ${url}`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}
