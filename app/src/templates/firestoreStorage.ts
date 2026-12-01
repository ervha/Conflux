import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  runTransaction,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { toMillis } from '@/data/codec';
import { savedTemplateSchema, templateDraftSchema, templateIdSchema, type MigrationTemplateStorage } from './storage';

export type TemplateCollection =
  | { kind: 'personal'; uid: string }
  | { kind: 'shared'; spaceId: string };

export function templateCollection(db: Firestore, scope: TemplateCollection) {
  return scope.kind === 'personal'
    ? collection(db, 'users', scope.uid, 'templates')
    : collection(db, 'spaces', scope.spaceId, 'templates');
}

function decode(snap: QueryDocumentSnapshot) {
  const data = snap.data({ serverTimestamps: 'estimate' });
  return savedTemplateSchema.parse({
    ...data,
    id: snap.id,
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  });
}

export function createFirestoreTemplateStorage(
  db: Firestore,
  scope: TemplateCollection,
  uid: string,
): MigrationTemplateStorage {
  const ref = templateCollection(db, scope);
  const docFor = (id: string) => doc(ref, templateIdSchema.parse(id));

  return {
    async load(id) {
      const snap = await getDoc(docFor(id));
      return snap.exists() ? decode(snap) : null;
    },
    async loadConfirmed(id) {
      const snap = await getDocFromServer(docFor(id));
      return snap.exists() ? decode(snap) : null;
    },
    async importIfMissing(draft, id) {
      const data = templateDraftSchema.parse(draft);
      const target = docFor(id);
      await runTransaction(db, async (transaction) => {
        const existing = await transaction.get(target);
        if (!existing.exists()) {
          const clean: unknown = JSON.parse(JSON.stringify(data));
          transaction.set(target, { ...data, template: (clean as typeof data).template, createdBy: uid, updatedBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        }
      });
    },
    async list() {
      return (await getDocs(ref)).docs.map(decode);
    },
    async listConfirmed() {
      return (await getDocsFromServer(ref)).docs.map(decode);
    },
    async save(draft, id) {
      // JSON と同じ形に揃え、SDK が受け付けない undefined の任意項目を除く。
      const { template, ...metadata } = templateDraftSchema.parse(draft);
      const content: unknown = JSON.parse(JSON.stringify(template));
      const updated = { ...metadata, template: content, updatedBy: uid, updatedAt: serverTimestamp() };
      if (id !== undefined) {
        await updateDoc(docFor(id), updated);
        return id;
      }
      const target = doc(ref);
      await setDoc(target, { ...updated, createdBy: uid, createdAt: updated.updatedAt });
      return target.id;
    },
    delete: async (id) => deleteDoc(docFor(id)),
    subscribe(onUpdate, onError) {
      return onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        let templates;
        try {
          templates = snap.docs.map(decode);
        } catch (error) {
          onError(error);
          return;
        }
        onUpdate(templates);
      }, onError);
    },
  };
}
