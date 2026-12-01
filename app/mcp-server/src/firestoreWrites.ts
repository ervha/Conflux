import {
  FieldPath, FieldValue, Timestamp, type DocumentReference, type DocumentSnapshot, type Transaction,
} from 'firebase-admin/firestore';
import { REMOVE, applyEdits, type Change, type FieldEdit } from '@/data/changes';
import { FIRESTORE_CUBE_PARAM_KEYS, encodePartForFirestore } from '@/data/partDocument';
import { TRASH_RETENTION_MS } from '@/data/model';
import type { Part } from '@/domain';
import { ToolError, type SpaceSnapshot } from '@/mcp/storage';

function metadata(uid: string, rev: number | FieldValue) {
  return { rev, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() };
}

function deletionFields(deletedAt: number | null) {
  return {
    deletedAt: deletedAt === null ? null : FieldValue.serverTimestamp(),
    expireAt: deletedAt === null ? null : Timestamp.fromMillis(deletedAt + TRASH_RETENTION_MS),
  };
}

export function createPartDocument(part: Part, uid: string, deletedAt: number | null) {
  return { ...encodePartForFirestore(part), ...deletionFields(deletedAt), ...metadata(uid, 1) };
}

function updatePart(
  tx: Transaction, ref: DocumentReference, uid: string,
  edits: readonly FieldEdit[], extra: Record<string, unknown> = {},
) {
  const fields = edits.flatMap(({ path, value }) => [
    new FieldPath(...path), value === REMOVE ? FieldValue.delete() : value,
  ]);
  for (const [key, value] of Object.entries(extra)) fields.push(new FieldPath(key), value);
  tx.update(ref, new FieldPath('rev'), FieldValue.increment(1),
    new FieldPath('updatedBy'), uid, new FieldPath('updatedAt'), FieldValue.serverTimestamp(), ...fields);
}

interface WriteOptions {
  readonly tx: Transaction;
  readonly ref: DocumentReference;
  readonly uid: string;
  readonly now: number;
  readonly snapshot: SpaceSnapshot;
  readonly changes: readonly Change[];
  readonly memoDoc?: DocumentSnapshot;
}

export function writeChanges({ tx, ref, uid, now, snapshot, changes, memoDoc }: WriteOptions) {
  const parts = ref.collection('parts');
  const memos = new Map<string, string | null>();
  for (const change of changes) {
    switch (change.t) {
      case 'create':
        tx.create(parts.doc(change.part.id), createPartDocument(change.part, uid, change.trashed ? now : null));
        break;
      case 'update':
      case 'trash': {
        if (!snapshot.content.parts.has(change.id)) {
          throw new ToolError({ code: 'part_not_found', message: 'パーツが見つかりません。' });
        }
        const extra = change.t === 'trash' ? deletionFields(now) : {};
        updatePart(tx, parts.doc(change.id), uid, change.edits ?? [], extra);
        break;
      }
      case 'restore': {
        const entry = snapshot.trash.get(change.part.id);
        if (!entry) throw new ToolError({ code: 'part_not_found', message: 'パーツが見つかりません。' });
        const restored = applyEdits(entry.part, change.edits ?? []);
        const encoded = encodePartForFirestore(restored);
        for (const key of FIRESTORE_CUBE_PARAM_KEYS) {
          if (!Object.hasOwn(encoded, key)) encoded[key] = FieldValue.delete();
        }
        updatePart(tx, parts.doc(restored.id), uid, [], { ...encoded, ...deletionFields(null) });
        break;
      }
      case 'purge':
        tx.delete(parts.doc(change.id));
        break;
      case 'rename':
        tx.update(ref, { name: change.name, ...metadata(uid, FieldValue.increment(1)) });
        break;
      case 'memo':
        memos.set(change.ch, change.text);
        break;
    }
  }
  if (!memoDoc) return;
  if (memoDoc.exists) {
    const fields = [...memos].flatMap(([ch, text]) => [new FieldPath('memos', ch), text ?? FieldValue.delete()]);
    tx.update(memoDoc.ref, new FieldPath('rev'), FieldValue.increment(1),
      new FieldPath('updatedBy'), uid, new FieldPath('updatedAt'), FieldValue.serverTimestamp(), ...fields);
  } else {
    const initial = Object.fromEntries([...memos].filter(([, text]) => text !== null));
    tx.create(memoDoc.ref, { memos: initial, ...metadata(uid, 1) });
  }
}
