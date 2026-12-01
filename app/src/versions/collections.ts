import { collection, type Firestore } from 'firebase/firestore';

export function versionCollections(db: Firestore, spaceId: string) {
  return {
    metadata: collection(db, 'spaces', spaceId, 'versions'),
    payloads: collection(db, 'spaces', spaceId, 'versionPayloads'),
  };
}
