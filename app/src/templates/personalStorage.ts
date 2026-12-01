import type { Firestore } from 'firebase/firestore';
import { canCreateCloudSpace, type AuthState } from '@/data/auth';
import type { MutableKeyValueStore } from '@/data/guest/localStore';
import { createFirestoreTemplateStorage } from './firestoreStorage';
import { createLocalTemplateStorage } from './localStorage';
import type { MigrationTemplateStorage } from './storage';

export function localPersonalTemplateScope(auth: AuthState): string {
  return auth.kind === 'guest' ? 'personal/guest' : `personal/user/${encodeURIComponent(auth.uid)}`;
}

export function createPersonalTemplateStorage(
  db: Firestore,
  kv: MutableKeyValueStore,
  auth: AuthState,
): MigrationTemplateStorage {
  if (canCreateCloudSpace(auth)) {
    return createFirestoreTemplateStorage(db, { kind: 'personal', uid: auth.uid }, auth.uid);
  }
  const uid = auth.kind === 'guest' ? null : auth.uid;
  return createLocalTemplateStorage(kv, localPersonalTemplateScope(auth), uid);
}
