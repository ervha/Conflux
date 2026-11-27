// 保存先（Firestore・端末内ゲスト保存）を差し替えられる共通の SpaceHandle 境界（評価ドキュメント 3.6）。
import type { PartIssue } from '@/domain';
import type { Change } from './changes';
import type { PartMeta, Role, SpaceContent, TrashedPart } from './model';
import type { WriteStats } from './writeQueue';

export interface SyncMeta {
  readonly hasPendingWrites: boolean;
  readonly fromCache: boolean;
  readonly fatalError: unknown | null;
}

export interface SpaceHandle {
  readonly spaceId: string;
  readonly source: 'cloud' | 'guest';
  /** サーバーと同期が完了した時点で解決する（ゲストでは即解決）。 */
  readonly ready: Promise<void>;
  /** ローカル（キャッシュまたは端末内）の初期読み込みが終わった時点で解決する。 */
  readonly localReady: Promise<void>;
  state(): SpaceContent;
  role(): Role | null;
  meta(): SyncMeta;
  partMeta(partId: string): PartMeta | undefined;
  partIssues(): ReadonlyMap<string, readonly PartIssue[]>;
  malformedParts(): ReadonlyMap<string, readonly PartIssue[]>;
  apply(changes: readonly Change[]): { stats: WriteStats; done: Promise<void> };
  /** ごみ箱のパーツを読む。保持期間（30日）を過ぎたものは除外し、権限があれば自動削除する。 */
  listTrash(now?: number): Promise<TrashedPart[]>;
  /** 期限切れのごみ箱パーツを削除し、削除した ID を返す。 */
  purgeExpiredTrash(now?: number): Promise<string[]>;
  /** 接続の切り直し（disableNetwork → enableNetwork）。クラウドの SpaceHandle が提供する。 */
  toggleNetwork?(): Promise<void>;
  subscribe(listener: () => void): () => void;
  close(): void;
}
