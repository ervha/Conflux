import { randomUUID } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { Change } from '@/data/changes';
import { partShapeSchema } from '@/domain';
import { day, digest } from './oauth/protocol.ts';

interface ToolAudit {
  uid: string;
  clientId: string;
  tokenId: string;
  spaceId: string | null;
  tool: string;
  scope: 'read' | 'write';
  changedFields: string[];
  outcome: 'success' | 'error' | 'confirmation_required';
  errorCode: string | null;
  durationMs: number;
  estFirestoreReads: number;
  estFirestoreWrites: number;
}

export function auditSpaceId(value: unknown) {
  if (typeof value !== 'string' || !value) return null;
  return /^[a-f0-9]{48}$/.test(value) ? value : digest(value);
}

export function createAudit(db: Firestore) {
  return async (tool: ToolAudit) => {
    const now = Date.now();
    const id = randomUUID();
    const entry = {
      severity: tool.outcome === 'error' ? 'WARNING' : 'INFO',
      event: 'mcp.tool', auditId: id, timestamp: new Date(now).toISOString(), ...tool,
    };
    process.stdout.write(JSON.stringify(entry) + '\n');
    try {
      await db.collection('mcpAudit').doc(id).create({ ...entry, expireAt: Timestamp.fromMillis(now + 90 * day) });
    } catch {
      // Keep the Cloud Logging record and the tool result if replication fails after a tool has committed.
      process.stdout.write(JSON.stringify({ severity: 'ERROR', event: 'mcp.audit_write_failed', auditId: id }) + '\n');
    }
  };
}

const partFields = new Set(partShapeSchema.options.flatMap((schema) => Object.keys(schema.shape)));

export function changeFields(changes: readonly Change[]) {
  const fields = new Set<string>();
  for (const change of changes) {
    switch (change.t) {
      case 'rename': fields.add('name'); break;
      case 'memo': fields.add('memos'); break;
      case 'create':
      case 'purge': fields.add('parts'); break;
      case 'trash':
      case 'restore': fields.add('parts.deletedAt'); break;
    }
    if ('edits' in change) {
      for (const { path: [field] } of change.edits ?? []) {
        if (field !== undefined && partFields.has(field)) fields.add('parts.' + field);
      }
    }
  }
  return [...fields].sort();
}
