// 同期層が扱うスペースの内容。保存先（端末内・Firestore）によらず同じ形にする。
import type { Part } from '@/domain';
import { sortParts } from '@/engine/circuit';

/** チャンネルメモ。キーはチャンネル番号の10進の文字列（'1'〜'999'）。 */
export type MemoMap = Readonly<Record<string, string>>;

export function sanitizeChecks(raw: unknown): CheckMap {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, true> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === true) result[key] = true;
  }
  return result;
}

/** 配線チェック（P09）。キーは `${partId}:${rowId}`、値は常に true。 */
export type CheckMap = Readonly<Record<string, true>>;

export const checkKey = (partId: string, rowId: string): string => `${partId}:${rowId}`;

/** 開いているスペースの内容。parts はごみ箱に入っていないパーツだけ。 */
export interface SpaceContent {
  readonly name: string;
  readonly parts: ReadonlyMap<string, Part>;
  readonly memos: MemoMap;
}

export const EMPTY_CONTENT: SpaceContent = { name: '', parts: new Map(), memos: {} };

export const DEFAULT_SPACE_NAME = 'スペース1';

/** パーツの同期メタデータ。 */
export interface PartMeta {
  readonly rev: number;
  readonly updatedBy: string;
  readonly updatedAt: number | null;
}

/** スペースの作成・取り込み状態。 */
export type SpaceState = 'importing' | 'ready';

/** 画面に出す保存・同期状態（評価ドキュメント P16・G0 引き継ぎ）。 */
export type SyncStatus = 'saved' | 'saving' | 'reconnecting' | 'offline' | 'error';

/** スペース一覧の項目。パーツは読まず名前と役割だけを持つ。 */
export interface SpaceListItem {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
  readonly state: SpaceState;
}

/** 招待の情報。token が共有リンクの秘密になる。 */
export interface InviteInfo {
  readonly spaceId: string;
  readonly token: string;
  readonly role: MemberRole;
  readonly expiresAt: number;
  readonly revokedAt: number | null;
  readonly createdBy: string;
}

/** スペース参加者の情報。 */
export interface MemberInfo {
  readonly uid: string;
  readonly role: MemberRole;
  readonly inviteId: string;
  readonly inviteIds: readonly string[];
  readonly joinedAt: number | null;
}

/** 参加者の削除や役割変更に伴い自動失効した招待の一覧。 */
export interface MemberInviteRevocationResult {
  readonly revokedInviteIds: readonly string[];
}

/** ごみ箱のパーツ。deletedAt はミリ秒。 */
export interface TrashedPart {
  readonly part: Part;
  readonly deletedAt: number;
}

/** ごみ箱の保持期間（J2: 30日で自動削除）。 */
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const isExpired = (deletedAt: number, now: number) => now - deletedAt >= TRASH_RETENTION_MS;

/** 役割。オーナーはスペースの文書、編集者・閲覧者は参加者の文書だけから決める（評価ドキュメント 3.7）。 */
export type Role = 'owner' | 'editor' | 'viewer';
export type MemberRole = Exclude<Role, 'owner'>;

export const canEditWith = (role: Role) => role !== 'viewer';

export function orderedParts(content: SpaceContent): Part[] {
  return sortParts([...content.parts.values()]);
}

/** キー順に依存しない比較用の文字列。 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function canonicalContent(content: SpaceContent): string {
  return canonical({ name: content.name, parts: orderedParts(content), memos: content.memos });
}

/** 推測できない ID（16 進 48 桁、192 ビット）。招待の token とスペースの ID に使う。 */
export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** パーツ・コネクト行の ID（16 進 20 桁）。スペースの中で重ならなければよい。 */
export function randomId(): string {
  return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
