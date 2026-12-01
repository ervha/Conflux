import { getAuth } from 'firebase-admin/auth';
import type { App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { FirebaseWebConfig } from './consent.ts';
import { loadSigningKeys } from './jwt.ts';
import { createOAuthServer } from './server.ts';
import { createOAuthStore } from './store.ts';

export function createFirebaseOAuth(input: {
  app: App;
  issuer: string;
  firebase: FirebaseWebConfig;
  env?: NodeJS.ProcessEnv;
}) {
  const { app, issuer, firebase, env = process.env } = input;
  if (!firebase.apiKey || !firebase.appId || !firebase.projectId ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(firebase.authDomain) ||
    (app.options.projectId && app.options.projectId !== firebase.projectId)) {
    throw new Error('Invalid Firebase web configuration');
  }
  const secret = env.MCP_CSRF_SECRET;
  const keySet = env.MCP_JWT_SIGNING_KEYS;
  if (!secret || !/^[A-Za-z0-9_-]+$/.test(secret) || !keySet) {
    throw new Error('Missing or invalid OAuth secrets');
  }
  return createOAuthServer({
    issuer, firebase, auth: getAuth(app), store: createOAuthStore(getFirestore(app)),
    csrfKey: Buffer.from(secret, 'base64url'), signingKeys: loadSigningKeys(keySet),
  });
}
