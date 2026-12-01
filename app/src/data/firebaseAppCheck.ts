import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean;
  }
}

export function initializeFirebaseAppCheck(app: FirebaseApp): void {
  const siteKey: unknown = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
  if (typeof siteKey !== 'string' || !siteKey.trim()) return;

  const debugToken: unknown = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
  if (typeof debugToken === 'string' && debugToken.trim()) {
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken.trim();
  }

  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey.trim()),
    isTokenAutoRefreshEnabled: true,
  });
}
