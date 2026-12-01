import { isIP } from 'node:net';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { day, digest, isRecord } from './oauth/protocol.ts';

const mode = z.enum(['normal', 'read_only', 'disabled']);
export type RuntimeMode = z.infer<typeof mode>;
type Scope = 'read' | 'write';
type Cost = { reads: number; writes: number };
type UserCall = { uid: string; scope: Scope };

const maxReads = 25_000;
const maxWrites = 10_000;
const userLimits = { read: 1_000, write: 300 };
const dailyCounts = z.object({ reads: z.int().nonnegative(), writes: z.int().nonnegative(), stopped: z.boolean() });
const userCounts = z.object({ read: z.int().nonnegative(), write: z.int().nonnegative() });
const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', dateStyle: 'short' });

export function createRuntime(db: Firestore, override?: string, now = Date.now) {
  const forced = override === undefined ? undefined : mode.parse(override);
  let cached: { value: Promise<RuntimeMode>; until: number } | undefined;
  let stoppedDate: string | undefined;

  return {
    mode() {
      if (forced) return Promise.resolve(forced);
      if (cached && now() < cached.until) return cached.value;
      const value = db.doc('mcpControl/runtime').get()
        .then((snapshot) => snapshot.exists ? mode.parse(snapshot.get('mode')) : 'normal' as const)
        .catch((error: unknown) => {
          if (cached?.value === value) cached = undefined;
          throw error;
        });
      cached = { value, until: now() + 5_000 };
      return value;
    },

    async reserve(cost: Cost, user?: UserCall): Promise<'allowed' | 'stopped' | 'user_limit'> {
      const current = now();
      const key = date.format(current);
      if (stoppedDate === key) return 'stopped';
      const globalRef = db.collection('mcpDailyUsage').doc(key);
      const userRef = user && db.collection('mcpUserDailyUsage').doc(key + '-' + digest(user.uid));
      const expireAt = Timestamp.fromMillis(current + 3 * day);

      const result = await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(globalRef);
        const counts = snapshot.exists
          ? dailyCounts.parse(snapshot.data()) : { reads: 0, writes: 0, stopped: false };
        if (counts.stopped) return 'stopped';
        let nextUserCounts: z.infer<typeof userCounts> | undefined;
        if (user && userRef) {
          const userSnapshot = await tx.get(userRef);
          const usage = userSnapshot.exists ? userCounts.parse(userSnapshot.data()) : { read: 0, write: 0 };
          if (usage[user.scope] >= userLimits[user.scope]) {
            const reads = counts.reads + 2;
            const writes = counts.writes + 1;
            tx.set(globalRef, { reads, writes, stopped: reads >= maxReads || writes >= maxWrites, expireAt });
            return 'user_limit';
          }
          nextUserCounts = { ...usage, [user.scope]: usage[user.scope] + 1 };
        }
        const reads = counts.reads + cost.reads + (userRef ? 2 : 1);
        const writes = counts.writes + cost.writes + (userRef ? 2 : 1);
        if (reads > maxReads || writes > maxWrites) {
          tx.set(globalRef, {
            reads: counts.reads + (userRef ? 2 : 1), writes: counts.writes + 1, stopped: true, expireAt,
          });
          return 'stopped';
        }
        if (userRef && nextUserCounts) tx.set(userRef, { ...nextUserCounts, expireAt });
        tx.set(globalRef, { reads, writes, stopped: reads >= maxReads || writes >= maxWrites, expireAt });
        return 'allowed';
      });
      if (result === 'stopped') stoppedDate = key;
      return result;
    },
  };
}

export function slidingWindow(now = Date.now) {
  const buckets = new Map<string, number[]>();
  const windowMs = 60_000;
  let sweepAt = 0;
  return (key: string, limit: number) => {
    const time = now();
    const cutoff = time - windowMs;
    if (time >= sweepAt) {
      for (const [id, entries] of buckets) {
        if ((entries.at(-1) ?? -Infinity) <= cutoff) buckets.delete(id);
      }
      sweepAt = time + windowMs;
    }
    const entries = buckets.get(key)?.filter((entry) => entry > cutoff) ?? [];
    if (entries.length >= limit || (!buckets.has(key) && buckets.size >= 10_000)) return false;
    entries.push(time);
    buckets.set(key, entries);
    return true;
  };
}

export function clientIp(peer: string | undefined, forwarded: string | undefined, hops: number) {
  const chain = forwarded?.split(',') ?? [];
  const candidate = hops > 0 ? chain.at(-hops)?.trim() : peer;
  if (!candidate || !isIP(candidate)) return 'unknown';
  const ip = candidate.startsWith('::ffff:') && isIP(candidate.slice(7)) === 4 ? candidate.slice(7) : candidate;
  return isIP(ip) === 6 ? new URL('http://[' + ip + ']').hostname : ip;
}

export function estimateToolCost(name: string, args: Record<string, unknown>, scope: 'read' | 'write') {
  // Includes one audit write. The transaction accounts separately for the quota documents.
  switch (name) {
    case 'validate_part':
    case 'check_game_constraints': return { reads: 0, writes: 1 };
    case 'simulate_circuit': return { reads: args.spaceId ? 310 : 0, writes: 1 };
    case 'get_part': return { reads: 3, writes: 1 };
    case 'get_space': return { reads: !args.includeParts ? 4 : 310, writes: 1 };
    case 'rename_space':
    case 'create_invite':
    case 'add_part':
    case 'update_part':
    case 'delete_part':
    case 'restore_part':
    case 'set_channel_memo': return { reads: 5, writes: 4 };
    case 'create_space': return { reads: 0, writes: 4 };
    case 'import_space': {
      const space = isRecord(args.data) ? args.data.space : null;
      const parts = isRecord(space) && Array.isArray(space.parts) ? space.parts.length : 0;
      return { reads: 1, writes: Math.min(parts, 500) + 4 };
    }
    case 'batch_update_parts': return { reads: 310, writes: 52 };
    case 'delete_space': return { reads: 315, writes: 4 };
    case 'purge_part': return { reads: 315, writes: 4 };
    default: return { reads: 310, writes: scope === 'write' ? 305 : 1 };
  }
}
