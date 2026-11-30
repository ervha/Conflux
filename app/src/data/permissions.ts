// 役割・認証状態・保存先から画面上の操作可否を一貫して導出する純粋関数（P12・P14・J3・J4）。
// 所有者移譲に関するフラグや操作は設けず、現行の ownerUid / members/{uid}.role モデルに合わせる。
import type { AuthState } from './auth';
import { canCreateCloudSpace } from './auth';
import { canEditWith, type Role } from './model';

export type SpaceSource = 'guest' | 'cloud';

export interface SpaceCapabilities {
  /** パーツ・配線・メモ・チェック・CH一括変更・履歴巻き戻しの編集可否。 */
  readonly canEditContent: boolean;
  /** スペース名の変更可否（J4: クラウドではオーナーのみ、編集者・閲覧者は不可）。 */
  readonly canRenameSpace: boolean;
  /** スペースの削除可否（J4: オーナーのみ）。 */
  readonly canDeleteSpace: boolean;
  /** 招待の発行・失効、参加者の役割変更・削除の可否（P14: クラウド共有スペースのオーナーのみ）。 */
  readonly canManageSharing: boolean;
  /** スペースからの退出可否（P12・P14: クラウド参加中の編集者・閲覧者のみ）。 */
  readonly canLeaveSpace: boolean;
  /** クラウドへの新規スペース作成可否。 */
  readonly canCreateCloudSpace: boolean;
  /** 端末内またはクラウドでの新規スペース作成可否。 */
  readonly canCreateSpace: boolean;
  /** ファイルからの新規スペース取り込み可否（匿名は新規スペース作成を伴うため不可）。 */
  readonly canImportSpace: boolean;
}

export interface DeriveCapabilitiesInput {
  readonly role: Role | null;
  readonly auth: AuthState;
  readonly source: SpaceSource | null;
  readonly supportsSharing: boolean;
}

export function deriveSpaceCapabilities(input: DeriveCapabilitiesInput): SpaceCapabilities {
  const hasSpace = input.role !== null && input.source !== null;
  const isOwner = hasSpace && input.role === 'owner';
  const canCreateCloud = canCreateCloudSpace(input.auth);
  const canCreate = input.auth.kind === 'guest' || canCreateCloud;

  return {
    canEditContent: hasSpace && canEditWith(input.role!),
    canRenameSpace: isOwner,
    canDeleteSpace: isOwner,
    canManageSharing: isOwner && input.supportsSharing && input.source === 'cloud',
    canLeaveSpace: input.source === 'cloud' && hasSpace && input.role !== 'owner',
    canCreateCloudSpace: canCreateCloud,
    canCreateSpace: canCreate,
    canImportSpace: canCreate,
  };
}
