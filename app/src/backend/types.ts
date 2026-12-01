// データ層（Firebase / ローカルプレビュー）を統一して扱うバックエンド抽象境界。
import type { VersionStorage } from '@/versions/storage';
import type { TemplateStorage } from '@/templates/storage';
import type { SendReport } from '@/reports/reportDraft';
import type { EmailAuth } from '@/data/emailAuth';
import type {
  AuthState,
  CheckStorage,
  DiffHistoryStorage,
  ImportedSpace,
  InviteInfo,
  LinkResult,
  LoginPlan,
  MemberInfo,
  MemberInviteRevocationResult,
  MemberRole,
  MigrationChoice,
  MigrationResult,
  Role,
  SpaceHandle,
  SpaceListItem,
  SpaceSource,
  UserPreferences,
} from '@/data';
import type { PresetId } from '@/preview/presets';
import type { PreviewAuthKind, StorageKind } from '@/routing';

export type GoogleAuthMethod = 'popup' | 'redirect';

export interface OpenSpaceOptions {
  readonly createIfMissing?: boolean;
  readonly defaultName?: string;
}

export interface OpenedSpaceContext {
  readonly handle: SpaceHandle;
  readonly checkStorage: CheckStorage;
  readonly versions: VersionStorage | null;
  readonly sharedTemplates: TemplateStorage | null;
  readonly historyStorage: DiffHistoryStorage;
  readonly source: SpaceSource;
}

export interface AppBackend {
  readonly kind: 'preview' | 'firebase';
  readonly label: string;
  readonly supportsSharing: boolean;
  readonly emailAuth?: EmailAuth;
  readonly sendReport?: SendReport;

  subscribeAuth(listener: (auth: AuthState) => void): () => void;
  getAuth(): AuthState;

  checkRedirectResult(): Promise<AuthState | null>;
  signInWithGoogle(method?: GoogleAuthMethod): Promise<AuthState | null>;
  signInAnonymously(): Promise<AuthState>;
  linkAnonymousWithGoogle(method?: GoogleAuthMethod): Promise<LinkResult | null>;
  completeAlreadyInUseSignIn(error: unknown): Promise<AuthState>;
  signOut(): Promise<void>;

  personalTemplates(): TemplateStorage;
  listSpaces(): Promise<readonly SpaceListItem[]>;
  createSpace(name: string): Promise<string>;
  deleteSpace(spaceId: string): Promise<void>;
  leaveSpace(spaceId: string): Promise<void>;
  openSpace(spaceId: string, options?: OpenSpaceOptions): Promise<OpenedSpaceContext>;
  importSpace(imported: ImportedSpace): Promise<string>;

  listInvites(spaceId: string): Promise<readonly InviteInfo[]>;
  createInvite(spaceId: string, role: MemberRole, ttlMs?: number): Promise<InviteInfo>;
  revokeInvite(spaceId: string, token: string): Promise<void>;
  listMembers(spaceId: string): Promise<readonly MemberInfo[]>;
  updateMemberRole(spaceId: string, memberUid: string, role: MemberRole): Promise<MemberInviteRevocationResult>;
  transferSpaceOwnership(spaceId: string, memberUid: string): Promise<void>;
  removeMember(spaceId: string, memberUid: string): Promise<MemberInviteRevocationResult>;
  joinWithInvite(spaceId: string, token: string, role: MemberRole): Promise<void>;

  planLoginMigration(): Promise<LoginPlan>;
  executeLoginMigration(
    choices: MigrationChoice | ReadonlyMap<string, MigrationChoice>,
  ): Promise<MigrationResult>;

  loadUserPreferences(): Promise<Partial<UserPreferences> | null>;
  saveUserPreferences(prefs: Partial<UserPreferences>): Promise<void>;

  dispose(): Promise<void>;
}

/** ローカルプレビュー専用の検証・切替コントローラ。 */
export interface PreviewBackendControls {
  setPreviewAuthKind(kind: PreviewAuthKind): void;
  setPreviewRoleOverride(role: Role | null): void;
  getPreviewRoleOverride(): Role | null;
  setStorageKind(storage: StorageKind): void;
  getStorageKind(): StorageKind;
  ensurePresetSeed(preset: PresetId): Promise<string>;
  resetPresetSeed(preset: PresetId): Promise<string>;
  seedMigrationPreviewSample(): Promise<void>;
}

export function hasPreviewControls(
  backend: AppBackend,
): backend is AppBackend & PreviewBackendControls {
  return backend.kind === 'preview';
}
