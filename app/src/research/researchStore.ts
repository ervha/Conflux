import { collection, doc, onSnapshot, runTransaction, type Firestore } from 'firebase/firestore';
import {
  advanceResearch,
  initialConnectItems,
  initialSubcategoryItems,
  masterSchema,
  researchRecordSchema,
  retiredConnectItemIds,
  type MasterItem,
  type ResearchAction,
  type ResearchRecord,
  type ResearchRecords,
} from './researchRecords';

import { PART_ID, RESEARCH_KEY, researchKey } from './researchIds';

export interface ResearchStore {
  uid: string;
  readonly isAdmin?: boolean;
  subscribeRecords(read: (records: ResearchRecords) => void, fail: () => void): () => void;
  subscribeMaster(read: (items: readonly MasterItem[]) => void, fail: () => void): () => void;
  send(action: ResearchAction): Promise<void>;
  saveMaster(item: MasterItem, previousLabel?: string): Promise<void>;
}

export function createResearchStore(db: Firestore, uid: string, isAdmin = false): ResearchStore {
  const records = collection(db, 'researchRecords');
  const master = collection(db, 'researchMaster');
  const defaults = new Map([...initialConnectItems, ...initialSubcategoryItems].map((item) => [item.id, item]));

  return {
    uid,
    isAdmin,
    subscribeRecords(read, fail) {
      return onSnapshot(records, { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache) return;
        const next = new Map<string, ResearchRecord>();
        for (const entry of snapshot.docs) {
          if (!RESEARCH_KEY.test(entry.id)) continue;
          const record = researchRecordSchema.safeParse(entry.data());
          if (record.success) next.set(entry.id, record.data);
        }
        read(next);
      }, fail);
    },
    subscribeMaster(read, fail) {
      return onSnapshot(master, { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache) return;
        const next = new Map(initialConnectItems.map((item) => [item.id, item]));
        const categoryLabels = new Set<string>();
        for (const entry of snapshot.docs) {
          const item = masterSchema.safeParse({ ...entry.data(), id: entry.id });
          if (item.success && !(item.data.kind === 'connect' && retiredConnectItemIds.has(entry.id))) {
            next.set(entry.id, item.data);
            if (item.data.kind === 'category') categoryLabels.add(item.data.label);
          }
        }
        for (const item of initialSubcategoryItems) {
          if (!next.has(item.id) && !categoryLabels.has(item.label)) next.set(item.id, item);
        }
        read([...next.values()]);
      }, fail);
    },
    async send(action) {
      if (!PART_ID.test(action.id)) throw new Error('調査項目 ID が無効です。');
      const ref = doc(records, researchKey(action));
      const date = new Date().toISOString().slice(0, 10);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.exists() ? researchRecordSchema.parse(snapshot.data()) : undefined;
        const next = advanceResearch(current, action, uid, date, isAdmin);
        if (next) {
          transaction.set(ref, next);
        } else {
          transaction.delete(ref);
        }
      });
    },
    async saveMaster(item, previousLabel) {
      if (isAdmin) throw new Error('管理者モードではマスターを保存できません。');
      const { id, kind, label } = masterSchema.parse(item);
      const ref = doc(master, id);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.exists()
          ? masterSchema.parse({ ...snapshot.data(), id })
          : defaults.get(id);
        if (current?.label !== previousLabel || (current && current.kind !== kind)) {
          throw new Error('項目が更新されました。最新の名前を確認してから編集してください。');
        }
        transaction.set(ref, { kind, label });
      });
    },
  };
}
