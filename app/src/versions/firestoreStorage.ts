import {
  Bytes, deleteField, doc, getCountFromServer, getDocFromServer, getDocsFromServer,
  onSnapshot, orderBy, query, serverTimestamp, updateDoc, writeBatch,
  type Firestore, type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { fetchRole } from '@/data/sharing';
import { versionCollections } from './collections';
import { decodeSnapshot, encodeSnapshot, PAYLOAD_ENCODING, SNAPSHOT_VERSION } from './snapshot';
import { versionDetailsSchema, versionMetadataSchema, type VersionStorage } from './storage';

const MAX_SPACE_VERSIONS = 30;

function readMetadata(doc: QueryDocumentSnapshot) {
  return { id: doc.id, ...versionMetadataSchema.parse(doc.data()) };
}

export function createFirestoreVersionStorage(db: Firestore, spaceId: string, uid: string): VersionStorage {
  const { metadata, payloads } = versionCollections(db, spaceId);
  const ordered = query(metadata, orderBy('createdAt', 'desc'));

  async function requireWriter() {
    const role = await fetchRole(db, uid, spaceId);
    if (role !== 'owner' && role !== 'editor') throw new Error('版を編集する権限がありません。');
    return role;
  }

  async function requireManager(id: string) {
    const role = await requireWriter();
    const version = await getDocFromServer(doc(metadata, id));
    if (!version.exists()) throw new Error('版が見つかりません。');
    if (role === 'editor' && readMetadata(version).createdBy !== uid) {
      throw new Error('編集者は自分が保存した版のみ変更できます。');
    }
    return version.ref;
  }

  let pendingSave: Promise<unknown> = Promise.resolve();

  return {
    spaceId,
    async requireWriter() {
      await requireWriter();
    },

    async list() {
      return (await getDocsFromServer(ordered)).docs.map(readMetadata);
    },

    subscribe(onUpdate, onError) {
      return onSnapshot(ordered, { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        try {
          onUpdate(snapshot.docs.map(readMetadata));
        } catch (error) {
          onError(error instanceof Error ? error : new Error(String(error)));
        }
      }, onError);
    },

    async loadPayload(id) {
      const snapshot = await getDocFromServer(doc(payloads, id));
      if (!snapshot.exists()) return null;
      const bytes: unknown = snapshot.data().payload;
      if (!(bytes instanceof Bytes)) throw new Error('版のペイロードが不正です。');
      return decodeSnapshot(spaceId, bytes.toUint8Array());
    },

    create(details, content) {
      const save = async () => {
        const fields = versionDetailsSchema.parse(details);
        await requireWriter();
        const { bytes, ...summary } = await encodeSnapshot(content);
        const count = (await getCountFromServer(metadata)).data().count;
        if (count >= MAX_SPACE_VERSIONS) throw new Error('1 スペースに保存できる版は 30 件までです。');
        const ref = doc(metadata);
        const batch = writeBatch(db);
        const audit = { createdBy: uid, createdAt: serverTimestamp() };
        batch.set(ref, {
          name: fields.name,
          ...(fields.note === undefined ? {} : { note: fields.note }),
          ...summary,
          ...audit,
          snapshotVersion: SNAPSHOT_VERSION,
          payloadEncoding: PAYLOAD_ENCODING,
          payloadBytes: bytes.byteLength,
        });
        batch.set(doc(payloads, ref.id), { payload: Bytes.fromUint8Array(bytes), createdBy: uid });
        await batch.commit();
        return ref.id;
      };
      const result = pendingSave.then(save);
      pendingSave = result.catch(() => undefined);
      return result;
    },

    async updateMeta(id, details) {
      const { name, note } = versionDetailsSchema.parse(details);
      const ref = await requireManager(id);
      await updateDoc(ref, { name, note: note ?? deleteField() });
    },

    async delete(id) {
      const ref = await requireManager(id);
      await writeBatch(db).delete(ref).delete(doc(payloads, id)).commit();
    },
  };
}
