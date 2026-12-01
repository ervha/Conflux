// ローカルプレビューおよび UI / 権限マトリクステスト用のインメモリ・IndexedDB バックエンド実装。
// 招待期限・取消・参加者削除時の同時取消・J1/J2/J3/J4 権限規則をデータ層と同じ基準で再現する。
import {
  DEFAULT_INVITE_TTL_MS,
  DEFAULT_SPACE_NAME,
  GuestStore,
  IndexedDbStore,
  InviteRevocationError,
  LocalDiffHistoryStore,
  MemoryStore,
  assertCanCreateCloudSpace,
  canCreateCloudSpace,
  createGuestCheckStorage,
  importSpaceToGuest,
  isExpired,
  isPristine,
  isRoleDemotion,
  matchesSpaceSnapshot,
  openGuestSpace,
  randomToken,
  sanitizeChecks,
  type AuthState,
  type CheckStorage,
  type GuestSpace,
  type ImportedSpace,
  type InviteInfo,
  type LinkResult,
  type LoginPlan,
  type MemberInfo,
  type MemberInviteRevocationResult,
  type MemberRole,
  type MigrationChoice,
  type MigrationResult,
  type MutableKeyValueStore,
  type Role,
  type SpaceHandle,
  type SpaceListItem,
  type SpaceSource,
  type UserPreferences,
} from '@/data';
import { createLocalTemplateStorage } from '@/templates/localStorage';
import { localPersonalTemplateScope } from '@/templates/personalStorage';
import type { TemplateStorage } from '@/templates/storage';
import { migrateTemplate, templateMigrationCandidates } from '@/templates/migration';
import { buildPresetSeed, type PresetId } from '@/preview/presets';
import { wrapHandleWithRole } from '@/preview/roleOverrideHandle';
import type { PreviewAuthKind, StorageKind } from '@/routing';
import type {
  AppBackend,
  GoogleAuthMethod,
  OpenSpaceOptions,
  OpenedSpaceContext,
  PreviewBackendControls,
} from './types';

export interface LocalPreviewBackendOptions {
  readonly initialAuth?: PreviewAuthKind;
  readonly initialRole?: Role | null;
  readonly initialStorage?: StorageKind;
  readonly seedDemoSharing?: boolean;
  readonly simulatePopupBlocked?: boolean;
  readonly simulateAlreadyInUse?: boolean;
  readonly simulateOfflineMigration?: boolean;
  readonly simulateInviteRevokeError?: boolean;
  readonly now?: () => number;
}

const PREVIEW_ANON_AUTH = {
  kind: 'anonymous',
  uid: 'preview-anon-uid-001',
} as const satisfies AuthState;

const PREVIEW_GOOGLE_AUTH = {
  kind: 'google',
  uid: 'preview-google-uid-001',
  email: null,
  displayName: 'プレビュー利用者',
} as const satisfies AuthState;

const PREVIEW_EXISTING_GOOGLE_AUTH = {
  kind: 'google',
  uid: 'preview-google-uid-002',
  email: null,
  displayName: '既存アカウント',
} as const satisfies AuthState;

function wrapPreviewHandle(inner: SpaceHandle, role: Role, source: SpaceSource): SpaceHandle {
  const withRole = wrapHandleWithRole(inner, role);
  if (withRole.source === source) return withRole;
  return { ...withRole, source };
}

function wrapReadyCheckStorage(ready: Promise<void>, raw: CheckStorage): CheckStorage {
  return {
    load: async () => {
      await ready;
      return raw.load();
    },
    save: async (next, changedKeys) => {
      await ready;
      return raw.save(next, changedKeys);
    },
  };
}

export class LocalPreviewBackend implements AppBackend, PreviewBackendControls {
  readonly kind = 'preview' as const;
  readonly label = 'ローカルプレビュー';
  readonly supportsSharing = true;

  private readonly memoryLocalKv = new MemoryStore();
  private idbLocalKv: IndexedDbStore | null = null;
  private readonly cloudKv = new MemoryStore();
  private readonly cloudHistory = new LocalDiffHistoryStore(this.cloudKv);
  private kvChain: Promise<void> = Promise.resolve();

  private storageKind: StorageKind;
  private auth: AuthState;
  private previousAnonymousUid: string | null = null;
  private anonymousDestinationUid: string | null = null;
  private roleOverride: Role | null;
  private readonly nowFn: () => number;
  private readonly authListeners = new Set<(auth: AuthState) => void>();

  private readonly invitesBySpace = new Map<string, InviteInfo[]>();
  private readonly inviteUsagesBySpace = new Map<string, Map<string, Set<string>>>();
  private readonly membersBySpace = new Map<string, MemberInfo[]>();
  private readonly ownersBySpace = new Map<string, string>();
  private readonly leftSpaces = new Set<string>();
  private readonly deletedCloudSpaces = new Set<string>();
  private savedPrefs: Partial<UserPreferences> | null = null;

  simulatePopupBlocked: boolean;
  simulateAlreadyInUse: boolean;
  simulateOfflineMigration: boolean;
  simulateInviteRevokeError: boolean;

  constructor(options: LocalPreviewBackendOptions = {}) {
    this.storageKind = options.initialStorage ?? 'memory';
    this.nowFn = options.now ?? (() => Date.now());
    this.simulatePopupBlocked = options.simulatePopupBlocked ?? false;
    this.simulateAlreadyInUse = options.simulateAlreadyInUse ?? false;
    this.simulateOfflineMigration = options.simulateOfflineMigration ?? false;
    this.simulateInviteRevokeError = options.simulateInviteRevokeError ?? false;

    const kind = options.initialAuth ?? 'guest';
    this.auth =
      kind === 'google'
        ? PREVIEW_GOOGLE_AUTH
        : kind === 'anonymous'
          ? PREVIEW_ANON_AUTH
          : { kind: 'guest' };

    if (kind === 'anonymous' && options.initialRole === null) {
      this.roleOverride = 'editor';
    } else if (kind === 'anonymous' && options.initialRole === 'owner') {
      this.roleOverride = 'editor';
    } else {
      this.roleOverride = options.initialRole ?? null;
    }

    if (options.seedDemoSharing !== false) {
      this.seedDemoSharingData('preview-showcase');
    }
  }

  private seedDemoSharingData(spaceId: string): void {
    const now = this.nowFn();
    const editorToken = 'demo-invite-editor-0000000000000000000000000000';
    const viewerToken = 'demo-invite-viewer-0000000000000000000000000000';
    this.ownersBySpace.set(spaceId, PREVIEW_GOOGLE_AUTH.uid);
    this.invitesBySpace.set(spaceId, [
      {
        spaceId,
        token: editorToken,
        role: 'editor',
        expiresAt: now + DEFAULT_INVITE_TTL_MS,
        revokedAt: null,
        createdBy: PREVIEW_GOOGLE_AUTH.uid,
      },
      {
        spaceId,
        token: viewerToken,
        role: 'viewer',
        expiresAt: now + DEFAULT_INVITE_TTL_MS,
        revokedAt: null,
        createdBy: PREVIEW_GOOGLE_AUTH.uid,
      },
    ]);
    this.membersBySpace.set(spaceId, [
      {
        uid: 'member-editor-sample-01',
        role: 'editor',
        inviteId: editorToken,
        inviteIds: [editorToken],
        joinedAt: now - 3_600_000,
      },
      {
        uid: 'member-viewer-sample-02',
        role: 'viewer',
        inviteId: viewerToken,
        inviteIds: [viewerToken],
        joinedAt: now - 1_800_000,
      },
    ]);
    this.inviteUsagesBySpace.set(
      spaceId,
      new Map([
        ['member-editor-sample-01', new Set([editorToken])],
        ['member-viewer-sample-02', new Set([viewerToken])],
      ]),
    );
  }

  private getLocalKv(): MutableKeyValueStore {
    if (this.storageKind === 'guest' && typeof indexedDB !== 'undefined') {
      this.idbLocalKv ??= new IndexedDbStore('conflux-phase4-preview');
      return this.idbLocalKv;
    }
    return this.memoryLocalKv;
  }

  private getLocalStore(): GuestStore {
    return new GuestStore(this.getLocalKv());
  }

  private getCloudStore(): GuestStore {
    return new GuestStore(this.cloudKv);
  }

  private runKvTask<T>(task: () => Promise<T>): Promise<T> {
    const next = this.kvChain.then(task, task);
    this.kvChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private getLocalHistory(): LocalDiffHistoryStore {
    return new LocalDiffHistoryStore(this.getLocalKv());
  }

  private setAuthState(next: AuthState): void {
    if (this.auth.kind === 'anonymous' && next.kind !== 'anonymous') {
      this.previousAnonymousUid = this.auth.uid;
      this.anonymousDestinationUid = null;
    }
    if (next.kind === 'guest') {
      this.previousAnonymousUid = null;
      this.anonymousDestinationUid = null;
    }
    this.auth = next;
    for (const listener of this.authListeners) listener(next);
  }

  subscribeAuth(listener: (auth: AuthState) => void): () => void {
    this.authListeners.add(listener);
    return () => {
      this.authListeners.delete(listener);
    };
  }

  getAuth(): AuthState {
    return this.auth;
  }

  setPreviewAuthKind(kind: PreviewAuthKind): void {
    if (kind === 'guest') {
      this.setAuthState({ kind: 'guest' });
      return;
    }
    if (kind === 'anonymous') {
      if (this.roleOverride === 'owner' || this.roleOverride === null) {
        this.roleOverride = 'editor';
      }
      this.setAuthState(PREVIEW_ANON_AUTH);
      return;
    }
    this.setAuthState(PREVIEW_GOOGLE_AUTH);
  }

  setPreviewRoleOverride(role: Role | null): void {
    this.roleOverride = role;
  }

  getPreviewRoleOverride(): Role | null {
    return this.roleOverride;
  }

  setStorageKind(storage: StorageKind): void {
    this.storageKind = storage;
  }

  getStorageKind(): StorageKind {
    return this.storageKind;
  }

  private async ensurePresetSeedInternal(preset: PresetId): Promise<string> {
    const seed = buildPresetSeed(preset);
    const store = this.auth.kind === 'guest' ? this.getLocalStore() : this.getCloudStore();
    const data = await store.load();
    if (!data.spaces.some((s) => s.id === seed.spaceId)) {
      await store.saveAll({
        id: seed.spaceId,
        name: seed.name,
        parts: new Map(seed.parts.map((p) => [p.id, p])),
        memos: seed.memos,
        trash: [],
        checks: seed.checks,
      });
      if (this.auth.kind !== 'guest' && !this.ownersBySpace.has(seed.spaceId)) {
        this.ownersBySpace.set(seed.spaceId, PREVIEW_GOOGLE_AUTH.uid);
        if (!this.invitesBySpace.has(seed.spaceId)) {
          this.seedDemoSharingData(seed.spaceId);
        }
      }
    }
    return seed.spaceId;
  }

  ensurePresetSeed(preset: PresetId): Promise<string> {
    return this.runKvTask(() => this.ensurePresetSeedInternal(preset));
  }

  resetPresetSeed(preset: PresetId): Promise<string> {
    return this.runKvTask(async () => {
      const seed = buildPresetSeed(preset);
      const store = this.auth.kind === 'guest' ? this.getLocalStore() : this.getCloudStore();
      await store.load();
      await store.removeSpace(seed.spaceId);
      return this.ensurePresetSeedInternal(preset);
    });
  }

  /** 初回ログイン移行（J1）の確認用：クラウドとローカルにサンプルデータを準備する。 */
  seedMigrationPreviewSample(): Promise<void> {
    return this.runKvTask(async () => {
      const localStore = this.getLocalStore();
      const localData = await localStore.load();
      const showcase = buildPresetSeed('showcase', 'preview-local-draft');
      if (localData.spaces.every((s) => isPristine(s))) {
        await localStore.saveAll({
          id: showcase.spaceId,
          name: showcase.name,
          parts: new Map(showcase.parts.map((p) => [p.id, p])),
          memos: showcase.memos,
          trash: [],
          checks: showcase.checks,
        });
      }
      const cloudStore = this.getCloudStore();
      await cloudStore.load();
      const cloudSeed = buildPresetSeed('showcase');
      await cloudStore.saveAll({
        id: cloudSeed.spaceId,
        name: cloudSeed.name,
        parts: new Map(cloudSeed.parts.map((p) => [p.id, p])),
        memos: cloudSeed.memos,
        trash: [],
        checks: cloudSeed.checks,
      });
      this.ownersBySpace.set(cloudSeed.spaceId, PREVIEW_GOOGLE_AUTH.uid);
    });
  }

  async checkRedirectResult(): Promise<AuthState | null> {
    return null;
  }

  async signInWithGoogle(method: GoogleAuthMethod = 'popup'): Promise<AuthState | null> {
    if (method === 'popup' && this.simulatePopupBlocked) {
      const err = new Error('ポップアップがブロックされました。') as Error & { code: string };
      err.code = 'auth/popup-blocked';
      throw err;
    }
    this.setAuthState(PREVIEW_GOOGLE_AUTH);
    return this.auth;
  }

  async signInAnonymously(): Promise<AuthState> {
    if (this.roleOverride === 'owner' || this.roleOverride === null) {
      this.roleOverride = 'editor';
    }
    this.setAuthState(PREVIEW_ANON_AUTH);
    return this.auth;
  }

  async linkAnonymousWithGoogle(method: GoogleAuthMethod = 'popup'): Promise<LinkResult | null> {
    if (this.auth.kind === 'guest') {
      throw new Error('未ログインのまま紐付けはできません。');
    }
    if (method === 'popup' && this.simulatePopupBlocked) {
      const err = new Error('ポップアップがブロックされました。') as Error & { code: string };
      err.code = 'auth/popup-blocked';
      throw err;
    }
    if (this.auth.kind === 'anonymous' && this.simulateAlreadyInUse) {
      return {
        status: 'already-in-use',
        anonymousUid: this.auth.uid,
        error: new Error('auth/credential-already-in-use'),
      };
    }
    if (this.auth.kind === 'anonymous') {
      this.setAuthState({
        kind: 'google',
        uid: this.auth.uid,
        email: null,
        displayName: '紐付け済みアカウント',
      });
    }
    return { status: 'linked', auth: this.auth };
  }

  async completeAlreadyInUseSignIn(): Promise<AuthState> {
    this.setAuthState(PREVIEW_EXISTING_GOOGLE_AUTH);
    return this.auth;
  }

  async signOut(): Promise<void> {
    await this.cloudHistory.clearBySource('cloud');
    this.setAuthState({ kind: 'guest' });
  }

  private resolveEffectiveRole(spaceId: string): Role | null {
    const auth = this.auth;
    if (auth.kind === 'guest') {
      return this.roleOverride ?? 'owner';
    }
    if (this.roleOverride !== null) {
      if (auth.kind === 'anonymous' && this.roleOverride === 'owner') {
        return 'editor';
      }
      return this.roleOverride;
    }
    if (this.ownersBySpace.get(spaceId) === auth.uid) return 'owner';
    const member = (this.membersBySpace.get(spaceId) ?? []).find((m) => m.uid === auth.uid);
    if (member) return member.role;
    return auth.kind === 'google' ? 'owner' : 'editor';
  }

  private async listSpacesInternal(now = this.nowFn()): Promise<readonly SpaceListItem[]> {
    if (this.auth.kind === 'guest') {
      const data = await this.getLocalStore().load(now);
      return data.spaces.map((s) => ({
        id: s.id,
        name: s.name,
        role: this.roleOverride ?? ('owner' as const),
        state: 'ready' as const,
      }));
    }
    const data = await this.getCloudStore().load(now);
    return data.spaces
      .filter((s) => !this.leftSpaces.has(s.id) && !this.deletedCloudSpaces.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        role: this.resolveEffectiveRole(s.id) ?? 'viewer',
        state: 'ready' as const,
      }));
  }

  listSpaces(): Promise<readonly SpaceListItem[]> {
    return this.runKvTask(() => this.listSpacesInternal());
  }

  createSpace(name: string): Promise<string> {
    return this.runKvTask(async () => {
      const trimmed = name.trim() || DEFAULT_SPACE_NAME;
      if (this.auth.kind === 'guest') {
        const store = this.getLocalStore();
        await store.load();
        const id = randomToken();
        await store.saveAll({
          id,
          name: trimmed,
          parts: new Map(),
          memos: {},
          trash: [],
          checks: {},
        });
        return id;
      }
      assertCanCreateCloudSpace(this.auth);
      const cloudStore = this.getCloudStore();
      await cloudStore.load();
      const id = randomToken();
      await cloudStore.saveAll({
        id,
        name: trimmed,
        parts: new Map(),
        memos: {},
        trash: [],
        checks: {},
      });
      this.ownersBySpace.set(id, this.auth.uid);
      this.invitesBySpace.set(id, []);
      this.inviteUsagesBySpace.set(id, new Map());
      this.membersBySpace.set(id, []);
      return id;
    });
  }

  deleteSpace(spaceId: string): Promise<void> {
    return this.runKvTask(async () => {
      if (this.auth.kind === 'guest') {
        const store = this.getLocalStore();
        await store.load();
        const templates = createLocalTemplateStorage(this.getLocalKv(), `shared/${encodeURIComponent(spaceId)}`, null, this.nowFn);
        await Promise.all((await templates.list()).map(({ id }) => templates.delete(id)));
        await store.removeSpace(spaceId);
        await this.getLocalHistory().removeSpace(spaceId);
        return;
      }
      const role = this.resolveEffectiveRole(spaceId);
      if (role !== 'owner') {
        throw new Error('スペースの削除はオーナーのみ可能です。');
      }
      const cloudStore = this.getCloudStore();
      await cloudStore.load();
      await cloudStore.removeSpace(spaceId);
      await this.cloudHistory.removeSpace(spaceId);
      const templates = this.previewSharedTemplateStorage(spaceId);
      await Promise.all((await templates.list()).map(({ id }) => templates.delete(id)));
      this.deletedCloudSpaces.add(spaceId);
      this.invitesBySpace.delete(spaceId);
      this.inviteUsagesBySpace.delete(spaceId);
      this.membersBySpace.delete(spaceId);
    });
  }

  async leaveSpace(spaceId: string): Promise<void> {
    const auth = this.auth;
    if (auth.kind === 'guest') {
      throw new Error('ゲストのスペースからは退出できません。');
    }
    const role = this.resolveEffectiveRole(spaceId);
    if (role === 'owner') {
      throw new Error('オーナーは自分のスペースから退出できません。');
    }
    const list = this.membersBySpace.get(spaceId) ?? [];
    this.membersBySpace.set(
      spaceId,
      list.filter((m) => m.uid !== auth.uid),
    );
    this.leftSpaces.add(spaceId);
    await this.cloudHistory.removeSpace(spaceId);
  }

  personalTemplates(): TemplateStorage {
    const auth = this.auth;
    const uid = auth.kind === 'guest' ? null : auth.uid;
    return canCreateCloudSpace(auth)
      ? createLocalTemplateStorage(this.cloudKv, localPersonalTemplateScope(auth), auth.uid, this.nowFn)
      : createLocalTemplateStorage(this.getLocalKv(), localPersonalTemplateScope(auth), uid, this.nowFn);
  }

  private previewSharedTemplateStorage(spaceId: string): TemplateStorage {
    const auth = this.auth;
    return createLocalTemplateStorage(
      this.cloudKv,
      `shared/${encodeURIComponent(spaceId)}`,
      auth.kind === 'guest' ? null : auth.uid,
      this.nowFn,
    );
  }

  private openSharedTemplates(spaceId: string, role: Role): TemplateStorage {
    const auth = this.auth;
    const storage = this.previewSharedTemplateStorage(spaceId);
    const assertActive = () => {
      if (this.auth !== auth || this.deletedCloudSpaces.has(spaceId) || this.leftSpaces.has(spaceId)) {
        throw new Error('スペースへのアクセス権がありません。');
      }
    };
    const assertWritable = () => {
      assertActive();
      if (role === 'viewer' || this.resolveEffectiveRole(spaceId) === 'viewer') {
        throw new Error('共有テンプレートを編集できません。');
      }
    };
    return {
      async load(id) {
        assertActive();
        return storage.load(id);
      },
      async list() {
        assertActive();
        return storage.list();
      },
      save: (draft, id) => this.runKvTask(async () => {
        assertWritable();
        return storage.save(draft, id);
      }),
      delete: (id) => this.runKvTask(async () => {
        assertWritable();
        await storage.delete(id);
      }),
    };
  }

  openSpace(spaceId: string, options: OpenSpaceOptions = {}): Promise<OpenedSpaceContext> {
    return this.runKvTask(async () => {
      if (this.auth.kind === 'guest') {
        const store = this.getLocalStore();
        const rawHandle = openGuestSpace(store, spaceId, options);
        const effectiveRole = this.roleOverride ?? 'owner';
        const source: SpaceSource = effectiveRole === 'owner' ? 'guest' : 'cloud';
        const handle = wrapPreviewHandle(rawHandle, effectiveRole, source);
        return {
          handle,
          checkStorage: wrapReadyCheckStorage(
            rawHandle.ready,
            createGuestCheckStorage(store, spaceId),
          ),
          versions: null,
          sharedTemplates: createLocalTemplateStorage(this.getLocalKv(), `shared/${encodeURIComponent(spaceId)}`, null, this.nowFn),
          historyStorage: this.getLocalHistory(),
          source,
        };
      }
      const cloudStore = this.getCloudStore();
      const rawHandle = openGuestSpace(cloudStore, spaceId, options);
      const effectiveRole = this.resolveEffectiveRole(spaceId) ?? 'viewer';
      const handle = wrapPreviewHandle(rawHandle, effectiveRole, 'cloud');
      return {
        handle,
        checkStorage: wrapReadyCheckStorage(
          rawHandle.ready,
          createGuestCheckStorage(cloudStore, spaceId),
        ),
        versions: null,
        sharedTemplates: this.openSharedTemplates(spaceId, effectiveRole),
        historyStorage: this.cloudHistory,
        source: 'cloud',
      };
    });
  }

  importSpace(imported: ImportedSpace): Promise<string> {
    return this.runKvTask(async () => {
      if (this.auth.kind === 'guest') {
        const id = await importSpaceToGuest(this.getLocalStore(), imported);
        const storage = createLocalTemplateStorage(this.getLocalKv(), `shared/${encodeURIComponent(id)}`, null, this.nowFn);
        for (const template of imported.templates ?? []) await storage.save(template);
        return id;
      }
      assertCanCreateCloudSpace(this.auth);
      const id = await importSpaceToGuest(this.getCloudStore(), imported);
      const templates = this.previewSharedTemplateStorage(id);
      for (const template of imported.templates ?? []) await templates.save(template);
      this.ownersBySpace.set(id, this.auth.uid);
      this.invitesBySpace.set(id, []);
      this.inviteUsagesBySpace.set(id, new Map());
      this.membersBySpace.set(id, []);
      return id;
    });
  }

  private assertOwnerForSharing(spaceId: string): void {
    if (this.auth.kind !== 'google' || this.resolveEffectiveRole(spaceId) !== 'owner') {
      throw new Error('招待および参加者の管理はオーナーのみ実行できます。');
    }
  }

  async listInvites(spaceId: string): Promise<readonly InviteInfo[]> {
    this.assertOwnerForSharing(spaceId);
    return [...(this.invitesBySpace.get(spaceId) ?? [])];
  }

  async createInvite(
    spaceId: string,
    role: MemberRole,
    ttlMs = DEFAULT_INVITE_TTL_MS,
  ): Promise<InviteInfo> {
    this.assertOwnerForSharing(spaceId);
    const invite: InviteInfo = {
      spaceId,
      token: randomToken(),
      role,
      expiresAt: this.nowFn() + ttlMs,
      revokedAt: null,
      createdBy: this.auth.kind === 'guest' ? '' : this.auth.uid,
    };
    const existing = this.invitesBySpace.get(spaceId) ?? [];
    this.invitesBySpace.set(spaceId, [invite, ...existing]);
    return invite;
  }

  async revokeInvite(spaceId: string, token: string): Promise<void> {
    this.assertOwnerForSharing(spaceId);
    const now = this.nowFn();
    const existing = this.invitesBySpace.get(spaceId) ?? [];
    this.invitesBySpace.set(
      spaceId,
      existing.map((inv) => (inv.token === token && inv.revokedAt === null ? { ...inv, revokedAt: now } : inv)),
    );
  }

  private recordInviteUsage(spaceId: string, uid: string, token: string): void {
    let byUid = this.inviteUsagesBySpace.get(spaceId);
    if (!byUid) {
      byUid = new Map<string, Set<string>>();
      this.inviteUsagesBySpace.set(spaceId, byUid);
    }
    let tokens = byUid.get(uid);
    if (!tokens) {
      tokens = new Set<string>();
      byUid.set(uid, tokens);
    }
    tokens.add(token);
  }

  private collectUsedInviteIds(spaceId: string, memberUid: string, fallbackInviteId?: string): string[] {
    const tokens = new Set<string>(this.inviteUsagesBySpace.get(spaceId)?.get(memberUid));
    if (fallbackInviteId) tokens.add(fallbackInviteId);
    return [...tokens];
  }

  private findRevocableInviteIds(spaceId: string, tokens: readonly string[]): string[] {
    const invites = this.invitesBySpace.get(spaceId) ?? [];
    const activeSet = new Set(invites.filter((inv) => inv.revokedAt === null).map((inv) => inv.token));
    return tokens.filter((t) => activeSet.has(t));
  }

  private revokeInvitesByIds(spaceId: string, tokens: readonly string[]): void {
    if (tokens.length === 0) return;
    const targetSet = new Set(tokens);
    const now = this.nowFn();
    const existing = this.invitesBySpace.get(spaceId) ?? [];
    this.invitesBySpace.set(
      spaceId,
      existing.map((inv) => (targetSet.has(inv.token) && inv.revokedAt === null ? { ...inv, revokedAt: now } : inv)),
    );
  }

  async listMembers(spaceId: string): Promise<readonly MemberInfo[]> {
    this.assertOwnerForSharing(spaceId);
    return (this.membersBySpace.get(spaceId) ?? []).map((m) => ({
      ...m,
      inviteIds: this.collectUsedInviteIds(spaceId, m.uid, m.inviteId),
    }));
  }

  async updateMemberRole(
    spaceId: string,
    memberUid: string,
    role: MemberRole,
  ): Promise<MemberInviteRevocationResult> {
    this.assertOwnerForSharing(spaceId);
    const existing = this.membersBySpace.get(spaceId) ?? [];
    const target = existing.find((m) => m.uid === memberUid);
    if (!target) {
      throw new Error('対象の参加者が見つかりませんでした。');
    }
    if (!isRoleDemotion(target.role, role)) {
      if (target.role !== role) {
        this.membersBySpace.set(
          spaceId,
          existing.map((m) => (m.uid === memberUid ? { ...m, role } : m)),
        );
      }
      return { revokedInviteIds: [] };
    }

    const usedTokens = this.collectUsedInviteIds(spaceId, memberUid, target.inviteId);
    const activeTokens = this.findRevocableInviteIds(spaceId, usedTokens);
    if (this.simulateInviteRevokeError) {
      throw new InviteRevocationError(
        '参加者が使用した招待リンクの失効に失敗したため、役割の変更を完了できませんでした。時間をおいて再試行するか、招待リンク一覧から手動で失効してください。',
        { phase: 'revoke', targetInviteIds: activeTokens },
      );
    }

    this.revokeInvitesByIds(spaceId, activeTokens);
    this.membersBySpace.set(
      spaceId,
      existing.map((m) => (m.uid === memberUid ? { ...m, role } : m)),
    );
    return { revokedInviteIds: activeTokens };
  }

  async transferSpaceOwnership(spaceId: string, memberUid: string): Promise<void> {
    this.assertOwnerForSharing(spaceId);
    const auth = this.auth;
    if (auth.kind === 'guest' || this.ownersBySpace.get(spaceId) !== auth.uid) {
      throw new Error('オーナーのみ譲渡できます。');
    }
    const members = this.membersBySpace.get(spaceId) ?? [];
    if (memberUid === auth.uid || !members.some((member) => member.uid === memberUid)) {
      throw new Error('譲渡先の参加者が見つかりませんでした。');
    }
    const previous = members.find((member) => member.uid === auth.uid);
    const formerOwner: MemberInfo = previous
      ? { ...previous, role: 'editor' }
      : { uid: auth.uid, role: 'editor', joinedAt: this.nowFn(), inviteId: '', inviteIds: [] };
    this.membersBySpace.set(spaceId, [...members.filter((member) => member.uid !== auth.uid), formerOwner]);
    this.ownersBySpace.set(spaceId, memberUid);
    this.roleOverride = null;
  }

  /** 段階3 sharing.ts と同様に、参加者を外すと使用していた未失効招待もすべて同時に取り消す。 */
  async removeMember(spaceId: string, memberUid: string): Promise<MemberInviteRevocationResult> {
    this.assertOwnerForSharing(spaceId);
    const existing = this.membersBySpace.get(spaceId) ?? [];
    const target = existing.find((m) => m.uid === memberUid);
    const usedTokens = this.collectUsedInviteIds(spaceId, memberUid, target?.inviteId);
    const activeTokens = this.findRevocableInviteIds(spaceId, usedTokens);

    if (this.simulateInviteRevokeError) {
      throw new InviteRevocationError(
        '参加者が使用した招待リンクの失効に失敗したため、参加者の削除を完了できませんでした。時間をおいて再試行するか、招待リンク一覧から手動で失効してください。',
        { phase: 'revoke', targetInviteIds: activeTokens },
      );
    }

    this.revokeInvitesByIds(spaceId, activeTokens);
    this.membersBySpace.set(
      spaceId,
      existing.filter((m) => m.uid !== memberUid),
    );
    return { revokedInviteIds: activeTokens };
  }

  joinWithInvite(spaceId: string, token: string, role: MemberRole): Promise<void> {
    return this.runKvTask(async () => {
      if (this.auth.kind === 'guest') {
        throw new Error('スペースに参加するにはログインが必要です。');
      }
      if (this.deletedCloudSpaces.has(spaceId)) {
        throw new Error('permission-denied: スペースが見つかりません。');
      }
      const invites = this.invitesBySpace.get(spaceId) ?? [];
      const matched = invites.find(
        (inv) =>
          inv.token === token ||
          (token === 'demo-invite-editor' && inv.token.startsWith('demo-invite-editor-')) ||
          (token === 'demo-invite-viewer' && inv.token.startsWith('demo-invite-viewer-')),
      );
      const now = this.nowFn();
      if (!matched || matched.revokedAt !== null || matched.expiresAt <= now || matched.role !== role) {
        throw new Error('permission-denied: 招待リンクが無効または期限切れです。');
      }

      const cloudStore = this.getCloudStore();
      const cloudData = await cloudStore.load();
      if (!cloudData.spaces.some((s) => s.id === spaceId)) {
        const seed = buildPresetSeed('showcase', spaceId);
        await cloudStore.saveAll({
          id: seed.spaceId,
          name: seed.name,
          parts: new Map(seed.parts.map((p) => [p.id, p])),
          memos: seed.memos,
          trash: [],
          checks: seed.checks,
        });
      }

      const uid = this.auth.uid;
      const members = this.membersBySpace.get(spaceId) ?? [];
      this.recordInviteUsage(spaceId, uid, matched.token);
      const nextMember: MemberInfo = {
        uid,
        role: matched.role,
        inviteId: matched.token,
        inviteIds: this.collectUsedInviteIds(spaceId, uid, matched.token),
        joinedAt: now,
      };
      const rest = members.filter((m) => m.uid !== uid);
      this.membersBySpace.set(spaceId, [...rest, nextMember]);
      this.leftSpaces.delete(spaceId);
      this.roleOverride = matched.role;
    });
  }

  private async verifyImportedInCloudStore(
    cloudStore: GuestStore,
    space: GuestSpace,
    now: number,
  ): Promise<boolean> {
    if (this.deletedCloudSpaces.has(space.id)) return false;
    const reloaded = await cloudStore.load(now);
    if (cloudStore.hasDamaged(space.id)) return false;
    const cloudSpace = reloaded.spaces.find((s) => s.id === space.id);
    if (!cloudSpace) return false;
    return matchesSpaceSnapshot(space, cloudSpace, now);
  }

  private templateMigrationSources(uid: string) {
    if (this.anonymousDestinationUid && this.anonymousDestinationUid !== uid) this.previousAnonymousUid = null;
    this.anonymousDestinationUid = uid;
    const scopes = new Set(['personal/guest', `personal/user/${encodeURIComponent(uid)}`]);
    if (this.previousAnonymousUid) scopes.add(`personal/user/${encodeURIComponent(this.previousAnonymousUid)}`);
    return [...scopes].map((scope) => ({ scope, storage: createLocalTemplateStorage(this.getLocalKv(), scope, null, this.nowFn) }));
  }

  private async planLoginMigrationInternal(now = this.nowFn()): Promise<LoginPlan> {
    assertCanCreateCloudSpace(this.auth);
    if (this.simulateOfflineMigration) {
      throw new Error('オフラインのためサーバーからスペース一覧を取得できません。');
    }
    const guestData = await this.getLocalStore().load(now);
    const cloud = await this.listSpacesInternal(now);
    const hasTemplates = await Promise.all(guestData.spaces.map(async (space) =>
      (await createLocalTemplateStorage(this.getLocalKv(), `shared/${encodeURIComponent(space.id)}`, null, this.nowFn).list()).length > 0));
    const candidates = guestData.spaces.filter((s, index) => !isPristine(s) || hasTemplates[index]);
    const cloudNames = new Set(
      cloud
        .filter((c) => c.role === 'owner' && !guestData.spaces.some((g) => g.id === c.id))
        .map((c) => c.name),
    );
    const sameName = candidates.filter((s) => cloudNames.has(s.name)).map((s) => s.id);
    const target = createLocalTemplateStorage(this.cloudKv, localPersonalTemplateScope(this.auth), this.auth.uid, this.nowFn);
    const templates = await templateMigrationCandidates(this.templateMigrationSources(this.auth.uid), target);
    return { cloud, candidates, sameName, templates };
  }

  planLoginMigration(): Promise<LoginPlan> {
    return this.runKvTask(() => this.planLoginMigrationInternal());
  }

  executeLoginMigration(
    choices: MigrationChoice | ReadonlyMap<string, MigrationChoice>,
  ): Promise<MigrationResult> {
    return this.runKvTask(async () => {
      assertCanCreateCloudSpace(this.auth);
      const now = this.nowFn();
      const plan = await this.planLoginMigrationInternal(now);
      const localStore = this.getLocalStore();
      await localStore.load(now);
      const cloudStore = this.getCloudStore();
      const cloudExistingIds = new Set((await cloudStore.load(now)).spaces.map((s) => s.id));

      const imported: string[] = [];
      const alreadyImported: string[] = [];
      const removedLocal: string[] = [];
      const keptLocal: string[] = [];
      const skippedLocal: string[] = [];

      for (const space of plan.candidates) {
        const choice: MigrationChoice =
          typeof choices === 'string' ? choices : (choices.get(space.id) ?? 'skip');
        if (choice === 'skip') {
          skippedLocal.push(space.id);
          continue;
        }

        if (cloudExistingIds.has(space.id)) {
          alreadyImported.push(space.id);
        } else {
          const cloned: GuestSpace = {
            id: space.id,
            name: space.name,
            parts: new Map([...space.parts.entries()].map(([id, part]) => [id, structuredClone(part)])),
            memos: { ...space.memos },
            trash: space.trash
              .filter((t) => !isExpired(t.deletedAt, now))
              .map((t) => ({ part: structuredClone(t.part), deletedAt: t.deletedAt })),
            checks: sanitizeChecks(space.checks),
          };
          await cloudStore.saveAll(cloned);
          this.ownersBySpace.set(space.id, this.auth.uid);
          imported.push(space.id);
        }

        const verifiedSpace = await this.verifyImportedInCloudStore(cloudStore, space, now);
        let verifiedTemplates = verifiedSpace;
        if (verifiedSpace) {
          const scope = `shared/${encodeURIComponent(space.id)}`;
          const source = createLocalTemplateStorage(this.getLocalKv(), scope, null, this.nowFn);
          const target = createLocalTemplateStorage(this.cloudKv, scope, this.auth.uid, this.nowFn);
          const entries = await templateMigrationCandidates([{ scope, storage: source }], target);
          for (const entry of entries) {
            if (!await migrateTemplate(source, target, entry, choice)) verifiedTemplates = false;
          }
        }
        if (choice === 'import') {
          const verified = verifiedSpace && verifiedTemplates;
          const removed = verified && (await localStore.removeSpace(space.id));
          if (removed) removedLocal.push(space.id);
          else keptLocal.push(space.id);
        } else {
          keptLocal.push(space.id);
        }
      }

      const sources = this.templateMigrationSources(this.auth.uid);
      const target = createLocalTemplateStorage(this.cloudKv, localPersonalTemplateScope(this.auth), this.auth.uid, this.nowFn);
      for (const candidate of plan.templates ?? []) {
        const choice = typeof choices === 'string' ? choices : choices.get(candidate.key) ?? 'skip';
        const source = sources.find((item) => item.scope === candidate.scope);
        if (source && choice !== 'skip' && !await migrateTemplate(source.storage, target, candidate, choice)) {
          throw new Error('テンプレートの保存内容を確認できませんでした。');
        }
      }
      return { plan, imported, alreadyImported, removedLocal, keptLocal, skippedLocal };
    });
  }

  async loadUserPreferences(): Promise<Partial<UserPreferences> | null> {
    return this.savedPrefs;
  }

  async saveUserPreferences(prefs: Partial<UserPreferences>): Promise<void> {
    this.savedPrefs = { ...this.savedPrefs, ...prefs };
  }

  async dispose(): Promise<void> {
    this.authListeners.clear();
    await this.idbLocalKv?.close();
    this.idbLocalKv = null;
  }
}
