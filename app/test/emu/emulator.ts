// ローカルの Firebase Emulator Suite（demo-connect-app）だけに接続するテスト補助。
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  inMemoryPersistence,
  initializeAuth,
  signInAnonymously,
  signInWithCredential,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  setLogLevel,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import { ConnectType, CubeType, createPart, type ConnectRow, type CubeTypeId, type Part } from '@/domain';
import { keysBetween, toAuthState, type AuthState, type MemoMap } from '@/data';

export const PROJECT_ID = 'demo-connect-app';
export const HOST = '127.0.0.1';
export const FIRESTORE_PORT = 8089;
export const AUTH_PORT = 9099;

setLogLevel('silent');

export interface EmuClient {
  readonly name: string;
  readonly app: FirebaseApp;
  readonly auth: Auth;
  readonly db: Firestore;
  readonly uid: string;
  authState(): AuthState;
  dispose(): Promise<void>;
}

export interface EmuClientOptions {
  readonly user?: string;
  readonly firestorePort?: number;
  readonly signIn?: boolean;
}

let serial = 0;

export function googleCredential(user: string) {
  return GoogleAuthProvider.credential(
    JSON.stringify({ sub: `sub-${user}`, email: `${user}@example.test`, email_verified: true }),
  );
}

export async function createEmuClient(name: string, options: EmuClientOptions = {}): Promise<EmuClient> {
  const app = initializeApp(
    {
      projectId: PROJECT_ID,
      apiKey: 'demo-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
    },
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
    name,
    app,
    auth,
    db,
    uid: auth.currentUser?.uid ?? '',
    authState: () => toAuthState(auth.currentUser),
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
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url, { method: 'DELETE' });
      if (res.ok) break;
      if (attempt === 5) throw new Error(`エミュレータの初期化に失敗しました: ${res.status} ${url}`);
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

export function makeEmuPart(
  index: number,
  options: {
    readonly spaceId?: string;
    readonly cubeType?: CubeTypeId;
    readonly order?: string;
    readonly name?: string;
    readonly channel?: number;
    readonly rowCount?: number;
  } = {},
): Part {
  const spaceId = options.spaceId ?? 'temp';
  const cubeType = options.cubeType ?? CubeType.buttonOrSwitch;
  const order = options.order ?? keysBetween(null, null, index + 1)[index]!;
  const base = createPart({
    id: `part-${index}`,
    spaceId,
    cubeType,
    order,
    name: options.name ?? `仕掛け${index}`,
    x: 120 + index * 320,
    y: 120,
  });

  const rowCount = options.rowCount ?? 2;
  if (rowCount === 0) return base;
  const rowOrders = keysBetween(null, null, rowCount);
  const connects: Record<string, ConnectRow> = {};
  for (let r = 0; r < rowCount; r++) {
    const isSend = r === 0 && cubeType === CubeType.buttonOrSwitch;
    connects[`row-${index}-${r}`] = {
      type: isSend ? ConnectType.sendOn : ConnectType.receive,
      channel: (options.channel ?? (index % 10) + 1) + r,
      label: `行${r}`,
      order: rowOrders[r]!,
    };
  }
  return { ...base, connects };
}

export function makeEmuBoard(
  count = 6,
  memoCount = 2,
  spaceId = 'temp',
): { parts: Part[]; memos: MemoMap } {
  const orders = keysBetween(null, null, count);
  const parts: Part[] = [];
  for (let i = 0; i < count; i++) {
    parts.push(makeEmuPart(i, { spaceId, order: orders[i]!, rowCount: 2 }));
  }
  const memos: Record<string, string> = {};
  for (let m = 1; m <= memoCount; m++) {
    memos[String(m)] = `メモ${m}`;
  }
  return { parts, memos };
}
