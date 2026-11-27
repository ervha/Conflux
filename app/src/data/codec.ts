// Firestore の文書とドメインの Part の相互変換。受信時に P02（Zod スキーマ）で検証する。
import { Timestamp } from 'firebase/firestore';
import { checkPart, partShapeSchema, type Part, type PartIssue } from '@/domain';
import { TRASH_RETENTION_MS, type PartMeta } from './model';

const META_KEYS = new Set(['rev', 'updatedBy', 'updatedAt', 'deletedAt', 'expireAt']);

export const OPTIONAL_CUBE_PARAM_KEYS = [
  'delaySeconds',
  'targetCount',
  'timerSeconds',
  'timerSendSeconds',
  'textEffect',
  'soundEffect',
  'teleportNum',
  'mineDirection',
  'mineReturnTime',
  'mineDistance',
  'actionType',
] as const;

export function encodePartForFirestore(part: Part): Record<string, unknown> {
  const raw = structuredClone(part) as Record<string, unknown>;
  delete raw.id;
  delete raw.spaceId;
  return raw;
}

export function toMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object' && 'toMillis' in value && typeof (value as { toMillis: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function trashExpireTimestamp(nowMs = Date.now()): Timestamp {
  return Timestamp.fromMillis(nowMs + TRASH_RETENTION_MS);
}

export type DecodedPartResult =
  | {
      readonly kind: 'ok';
      readonly part: Part;
      readonly issues: readonly PartIssue[];
      readonly meta: PartMeta;
      readonly deletedAt: number | null;
    }
  | {
      readonly kind: 'malformed';
      readonly id: string;
      readonly issues: readonly PartIssue[];
      readonly meta: PartMeta;
      readonly deletedAt: number | null;
    };

/**
 * Firestore から読んだパーツ文書を検証・変換する（評価ドキュメント P02）。
 * - 検証規則の違反（「名前が空」等）は捨てず、issues（「要修正」印用）を付けて返す。
 * - 形自体が壊れている場合も例外を投げず malformed として分離し、他のパーツを守る。
 */
export function decodePartFromFirestore(
  spaceId: string,
  id: string,
  data: Record<string, unknown>,
): DecodedPartResult {
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!META_KEYS.has(key)) rest[key] = value;
  }
  const meta: PartMeta = {
    rev: typeof data.rev === 'number' ? data.rev : 0,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    updatedAt: toMillis(data.updatedAt),
  };
  const deletedAt = toMillis(data.deletedAt);

  const candidate = { ...rest, id, spaceId };
  const shape = partShapeSchema.safeParse(candidate);
  if (!shape.success) {
    return {
      kind: 'malformed',
      id,
      meta,
      deletedAt,
      issues: shape.error.issues.map((i) => ({
        path: i.path,
        message: i.message,
        rule: undefined,
      })),
    };
  }

  const checked = checkPart(shape.data);
  return {
    kind: 'ok',
    part: shape.data,
    issues: checked.ok ? [] : checked.issues,
    meta,
    deletedAt,
  };
}
