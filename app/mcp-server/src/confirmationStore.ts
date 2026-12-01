import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import type { ConfirmationStore } from '@/mcp/confirmation';
import { cubeTypeSchema } from '@/domain';

const deleteTarget = z.object({ action: z.literal('delete_space'), spaceId: z.string() });
const purgeTarget = z.object({
  action: z.literal('purge_part'), spaceId: z.string(), partId: z.string(), expectedRev: z.int(),
});
const challenge = z.object({
  id: z.string(),
  status: z.enum(['pending', 'approved', 'consumed', 'cancelled', 'expired']),
  uid: z.string(),
  clientId: z.string().nullable(),
  target: z.discriminatedUnion('action', [deleteTarget, purgeTarget]),
  summary: z.discriminatedUnion('action', [
    deleteTarget.extend({ spaceName: z.string(), activePartCount: z.int(), trashedPartCount: z.int() }),
    purgeTarget.extend({ spaceName: z.string(), partName: z.string(), cubeType: cubeTypeSchema }),
  ]),
  createdAt: z.number(),
  expiresAt: z.number(),
  approvedAt: z.number().nullable(),
  consumedAt: z.number().nullable(),
  cancelledAt: z.number().nullable(),
});

export function createConfirmationStore(db: Firestore): ConfirmationStore {
  const collection = db.collection('mcpConfirmations');
  const ref = (id: string) => /^[a-f0-9]{48}$/.test(id) ? collection.doc(id) : null;
  const decode = (data: unknown) => data === undefined ? null : challenge.parse(data);

  return {
    async create(value) {
      await collection.doc(value.id).create({ ...value, expireAt: Timestamp.fromMillis(value.expiresAt) });
    },
    async get(id) {
      return decode((await ref(id)?.get())?.data());
    },
    transition(id, plan) {
      const document = ref(id);
      if (!document) return Promise.resolve(plan(null, Date.now()).result);
      return db.runTransaction(async (tx) => {
        const snapshot = await tx.get(document);
        const { next, result } = plan(decode(snapshot.data()), Date.now());
        if (next) tx.update(document, { ...next });
        return result;
      });
    },
  };
}
