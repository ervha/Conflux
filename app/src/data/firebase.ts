// Firebase JS SDK の初期化（ブラウザ・エミュレータ共通）。
import { deleteApp, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import { initializeFirebaseAppCheck } from './firebaseAppCheck';

export type CacheMode = 'persistent-multi' | 'persistent-single' | 'memory';

export interface EmulatorTarget {
  readonly host: string;
  readonly firestorePort: number;
  readonly authPort: number;
}

export interface FirebaseClientOptions {
  readonly name?: string;
  readonly cache?: CacheMode;
  readonly emulator?: EmulatorTarget;
}

export interface FirebaseClients {
  readonly app: FirebaseApp;
  readonly auth: Auth;
  readonly db: Firestore;
  dispose(): Promise<void>;
}

export function createFirebaseClients(
  config: FirebaseOptions,
  options: FirebaseClientOptions = {},
): FirebaseClients {
  const app = options.name ? initializeApp(config, options.name) : initializeApp(config);
  if (!options.emulator) initializeFirebaseAppCheck(app);
  const auth = getAuth(app);
  const cache = options.cache ?? 'persistent-multi';
  const localCache =
    cache === 'memory'
      ? memoryLocalCache()
      : cache === 'persistent-single'
        ? persistentLocalCache({ tabManager: persistentSingleTabManager({}) })
        : persistentLocalCache({ tabManager: persistentMultipleTabManager() });

  const db = initializeFirestore(app, { localCache });

  if (options.emulator) {
    connectAuthEmulator(auth, `http://${options.emulator.host}:${options.emulator.authPort}`, {
      disableWarnings: true,
    });
    connectFirestoreEmulator(db, options.emulator.host, options.emulator.firestorePort);
  }

  return {
    app,
    auth,
    db,
    async dispose() {
      await terminate(db);
      await deleteApp(app);
    },
  };
}
