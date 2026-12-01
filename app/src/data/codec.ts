import { Timestamp } from 'firebase/firestore';
import { TRASH_RETENTION_MS } from './model';

export * from './partDocument';

export function trashExpireTimestamp(nowMs = Date.now()): Timestamp {
  return Timestamp.fromMillis(nowMs + TRASH_RETENTION_MS);
}
