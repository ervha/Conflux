// Firebase 接続先の解決（本番 conflux-ngs、環境変数、確認用パラメータ ?backend=production / staging / emulator / preview）。
// 開発サーバー・テスト時は環境変数または ?backend= 指定がなければ null を返し、ローカルプレビューで起動する。
import type { FirebaseOptions } from 'firebase/app';
import type { EmulatorTarget } from './firebase';

/** 本番プロジェクト（conflux-ngs）の公開 Web 設定。 */
export const PRODUCTION_FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: 'AIzaSyBXOQuMhjEUpqLwOdl5jRiaoeMMecV7Yv8',
  authDomain: 'conflux-ngs.firebaseapp.com',
  projectId: 'conflux-ngs',
  storageBucket: 'conflux-ngs.firebasestorage.app',
  messagingSenderId: '603678482901',
  appId: '1:603678482901:web:0836f1a093979053e05d5c',
};

/** ステージング検証用プロジェクト（conflux-test-23667）の公開 Web 設定。 */
export const STAGING_FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: 'AIzaSyC8Ni9LEn6mJB6obtlJRHK5yOGX6aMOIQ0',
  authDomain: 'conflux-test-23667.firebaseapp.com',
  projectId: 'conflux-test-23667',
  storageBucket: 'conflux-test-23667.firebasestorage.app',
  messagingSenderId: '328541195395',
  appId: '1:328541195395:web:7de589c940631ad2525fb6',
};

export const EMULATOR_FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: 'demo-api-key',
  authDomain: 'demo-conflux-app.firebaseapp.com',
  projectId: 'demo-conflux-app',
};

export interface ResolvedFirebaseTarget {
  readonly config: FirebaseOptions;
  readonly emulator?: EmulatorTarget;
  readonly targetLabel: string;
}

export function resolveFirebaseConfig(
  backendParam?: string | null,
  env: Record<string, unknown> = (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {},
): ResolvedFirebaseTarget | null {
  if (import.meta.env.CONFLUX_PREVIEW && backendParam === 'preview') return null;

  if (backendParam === 'production') {
    return {
      config: PRODUCTION_FIREBASE_CONFIG,
      targetLabel: 'Firebase (本番: conflux-ngs)',
    };
  }

  if (backendParam === 'staging') {
    return {
      config: STAGING_FIREBASE_CONFIG,
      targetLabel: 'Firebase (ステージング: conflux-test-23667)',
    };
  }

  if (backendParam === 'emulator') {
    return {
      config: EMULATOR_FIREBASE_CONFIG,
      emulator: { host: '127.0.0.1', authPort: 9099, firestorePort: 8089 },
      targetLabel: 'Firebase (エミュレータ)',
    };
  }

  const apiKey = typeof env.VITE_FIREBASE_API_KEY === 'string' ? env.VITE_FIREBASE_API_KEY.trim() : '';
  const projectId = typeof env.VITE_FIREBASE_PROJECT_ID === 'string' ? env.VITE_FIREBASE_PROJECT_ID.trim() : '';
  const authDomain = typeof env.VITE_FIREBASE_AUTH_DOMAIN === 'string' ? env.VITE_FIREBASE_AUTH_DOMAIN.trim() : '';
  const appId = typeof env.VITE_FIREBASE_APP_ID === 'string' ? env.VITE_FIREBASE_APP_ID.trim() : '';

  if (!apiKey || !projectId || !authDomain || !appId) {
    if (!import.meta.env.CONFLUX_PREVIEW || (env.PROD === true && env.MODE !== 'test' && env.MODE !== 'local-preview')) {
      return {
        config: PRODUCTION_FIREBASE_CONFIG,
        targetLabel: 'Firebase (本番: conflux-ngs)',
      };
    }
    return null;
  }

  const storageBucket =
    typeof env.VITE_FIREBASE_STORAGE_BUCKET === 'string' ? env.VITE_FIREBASE_STORAGE_BUCKET.trim() : undefined;
  const messagingSenderId =
    typeof env.VITE_FIREBASE_MESSAGING_SENDER_ID === 'string'
      ? env.VITE_FIREBASE_MESSAGING_SENDER_ID.trim()
      : undefined;

  return {
    config: {
      apiKey,
      projectId,
      authDomain,
      appId,
      ...(storageBucket ? { storageBucket } : {}),
      ...(messagingSenderId ? { messagingSenderId } : {}),
    },
    targetLabel: `Firebase (${projectId})`,
  };
}
