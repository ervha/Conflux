import { createFirestoreVersionStorage } from '@/versions/firestoreStorage';
// Firebase Auth / Firestore を使う本番・ステージング・エミュレータ用バックエンド実装。
import {
  DEFAULT_SPACE_NAME,
  GuestStore,
  IndexedDbStore,
  LocalDiffHistoryStore,
  MemoryStore,
  assertCanCreateCloudSpace,
  createFirebaseClients,
  createGuestCheckStorage,
  createInvite,
  createSpace,
  deleteSpace,
  executeLoginMigration,
  getGoogleRedirectResult,
  importSpaceToCloud,
  importSpaceToGuest,
  joinWithInvite,
  leaveSpace,
  linkAnonymousWithGooglePopup,
  linkAnonymousWithGoogleRedirect,
  listInvites,
  listMembers,
  listMySpaces,
  loadUserPreferencesFromFirestore,
  observeAuth,
  openFirestoreSpace,
  openGuestSpace,
  planLogin,
  randomToken,
  removeMember,
  transferSpaceOwnership,
  revokeInvite,
  saveUserPreferencesToFirestore,
  signInAnonymous,
  signInWithAlreadyInUseError,
  signInWithGooglePopup,
  signInWithGoogleRedirect,
  signOutAndClearCache,
  toAuthState,
  updateMemberRole,
  createFirestoreCheckStorage,
  type AuthState,
  type FirebaseClients,
  type ImportedSpace,
  type InviteInfo,
  type MutableKeyValueStore,
  type LinkResult,
  type LoginPlan,
  type MemberInfo,
  type MemberInviteRevocationResult,
  type MemberRole,
  type MigrationChoice,
  type MigrationResult,
  type ResolvedFirebaseTarget,
  type SpaceListItem,
  type UserPreferences,
} from '@/data';
import { createFirestoreTemplateStorage } from '@/templates/firestoreStorage';
import { createPersonalTemplateStorage } from '@/templates/personalStorage';
import type { TemplateStorage } from '@/templates/storage';
import { createReportSender } from '@/reports/reportStore';
import { createEmailAuth } from '@/data/emailAuth';
import type { AppBackend, GoogleAuthMethod, OpenSpaceOptions, OpenedSpaceContext } from './types';

let clientCounter = 0;

export class FirebaseAppBackend implements AppBackend {
  readonly kind = 'firebase' as const;
  readonly label: string;
  readonly supportsSharing = true;
  readonly sendReport: ReturnType<typeof createReportSender>;

  private readonly target: ResolvedFirebaseTarget;
  private readonly guestKv: MutableKeyValueStore;
  private readonly guestStore: GuestStore;
  private readonly historyStorage: LocalDiffHistoryStore;
  private readonly authListeners = new Set<(auth: AuthState) => void>();

  private clients: FirebaseClients;
  private stopAuthObserver: () => void;
  private currentAuth: AuthState = { kind: 'guest' };

  constructor(target: ResolvedFirebaseTarget) {
    this.target = target;
    this.sendReport = createReportSender(target);
    this.label = target.targetLabel;
    this.guestKv =
      typeof indexedDB !== 'undefined' ? new IndexedDbStore('conflux-guest') : new MemoryStore();
    this.guestStore = new GuestStore(this.guestKv);
    this.historyStorage = new LocalDiffHistoryStore(this.guestKv);
    this.clients = this.initClients();
    this.currentAuth = toAuthState(this.clients.auth.currentUser);
    this.stopAuthObserver = this.attachAuthObserver();
  }

  private initClients(): FirebaseClients {
    clientCounter += 1;
    const cache = typeof indexedDB !== 'undefined' ? 'persistent-multi' : 'memory';
    return createFirebaseClients(this.target.config, {
      name: `conflux-app-${clientCounter}`,
      cache,
      emulator: this.target.emulator,
    });
  }

  private attachAuthObserver(): () => void {
    return observeAuth(this.clients.auth, (next) => {
      this.currentAuth = next;
      for (const listener of this.authListeners) listener(next);
    });
  }

  private notifyAuthListeners(): void {
    for (const listener of this.authListeners) listener(this.currentAuth);
  }

  subscribeAuth(listener: (auth: AuthState) => void): () => void {
    this.authListeners.add(listener);
    return () => {
      this.authListeners.delete(listener);
    };
  }

  getAuth(): AuthState {
    return this.currentAuth;
  }

  async checkRedirectResult(): Promise<AuthState | null> {
    const result = await getGoogleRedirectResult(this.clients.auth);
    if (result) {
      this.currentAuth = result;
      this.notifyAuthListeners();
    }
    return result;
  }

  get emailAuth() {
    return createEmailAuth(this.clients.auth, (next) => {
      this.currentAuth = next;
      this.notifyAuthListeners();
    });
  }

  async signInWithGoogle(method: GoogleAuthMethod = 'popup'): Promise<AuthState | null> {
    if (method === 'redirect') {
      await signInWithGoogleRedirect(this.clients.auth);
      return null;
    }
    const next = await signInWithGooglePopup(this.clients.auth);
    this.currentAuth = next;
    this.notifyAuthListeners();
    return next;
  }

  async signInAnonymously(): Promise<AuthState> {
    const next = await signInAnonymous(this.clients.auth);
    this.currentAuth = next;
    this.notifyAuthListeners();
    return next;
  }

  async linkAnonymousWithGoogle(method: GoogleAuthMethod = 'popup'): Promise<LinkResult | null> {
    if (method === 'redirect') {
      await linkAnonymousWithGoogleRedirect(this.clients.auth);
      return null;
    }
    const res = await linkAnonymousWithGooglePopup(this.clients.auth);
    if (res.status === 'linked') {
      this.currentAuth = res.auth;
      this.notifyAuthListeners();
    }
    return res;
  }

  async completeAlreadyInUseSignIn(error: unknown): Promise<AuthState> {
    const next = await signInWithAlreadyInUseError(this.clients.auth, error);
    this.currentAuth = next;
    this.notifyAuthListeners();
    return next;
  }

  async signOut(): Promise<void> {
    this.stopAuthObserver();
    try {
      await signOutAndClearCache(this.clients.auth, this.clients.db, this.historyStorage);
      await this.clients.dispose().catch(() => undefined);
    } finally {
      this.clients = this.initClients();
      this.currentAuth = { kind: 'guest' };
      this.stopAuthObserver = this.attachAuthObserver();
      this.notifyAuthListeners();
    }
  }

  async listSpaces(): Promise<readonly SpaceListItem[]> {
    if (this.currentAuth.kind === 'guest') {
      const data = await this.guestStore.load();
      return data.spaces.map((s) => ({
        id: s.id,
        name: s.name,
        role: 'owner' as const,
        state: 'ready' as const,
      }));
    }
    return listMySpaces(this.clients.db, this.currentAuth.uid);
  }

  async createSpace(name: string): Promise<string> {
    const trimmed = name.trim() || DEFAULT_SPACE_NAME;
    if (this.currentAuth.kind === 'guest') {
      await this.guestStore.load();
      const id = randomToken();
      await this.guestStore.saveAll({
        id,
        name: trimmed,
        parts: new Map(),
        memos: {},
        trash: [],
        checks: {},
      });
      return id;
    }
    assertCanCreateCloudSpace(this.currentAuth);
    return createSpace(this.clients.db, this.currentAuth, trimmed);
  }

  async deleteSpace(spaceId: string): Promise<void> {
    if (this.currentAuth.kind === 'guest') {
      await this.guestStore.load();
      await this.guestStore.removeSpace(spaceId);
      await this.historyStorage.removeSpace(spaceId);
      return;
    }
    await deleteSpace(this.clients.db, this.currentAuth.uid, spaceId);
    await this.historyStorage.removeSpace(spaceId);
  }

  async leaveSpace(spaceId: string): Promise<void> {
    if (this.currentAuth.kind === 'guest') {
      throw new Error('ゲストのスペースからは退出できません。');
    }
    await leaveSpace(this.clients.db, this.currentAuth.uid, spaceId);
    await this.historyStorage.removeSpace(spaceId);
  }

  personalTemplates(): TemplateStorage {
    return createPersonalTemplateStorage(this.clients.db, this.guestKv, this.currentAuth);
  }

  async openSpace(spaceId: string, options: OpenSpaceOptions = {}): Promise<OpenedSpaceContext> {
    if (this.currentAuth.kind === 'guest') {
      return {
        handle: openGuestSpace(this.guestStore, spaceId, options),
        checkStorage: createGuestCheckStorage(this.guestStore, spaceId),
        versions: null,
        sharedTemplates: null,
        historyStorage: this.historyStorage,
        source: 'guest',
      };
    }
    const uid = this.currentAuth.uid;
    return {
      handle: openFirestoreSpace(this.clients.db, uid, spaceId),
      checkStorage: createFirestoreCheckStorage(this.clients.db, uid, spaceId),
      versions: createFirestoreVersionStorage(this.clients.db, spaceId, uid),
      sharedTemplates: createFirestoreTemplateStorage(this.clients.db, { kind: 'shared', spaceId }, uid),
      historyStorage: this.historyStorage,
      source: 'cloud',
    };
  }

  async importSpace(imported: ImportedSpace): Promise<string> {
    if (this.currentAuth.kind === 'guest') {
      return importSpaceToGuest(this.guestStore, imported);
    }
    assertCanCreateCloudSpace(this.currentAuth);
    return importSpaceToCloud(this.clients.db, this.currentAuth, imported);
  }

  listInvites(spaceId: string): Promise<readonly InviteInfo[]> {
    return listInvites(this.clients.db, spaceId);
  }

  createInvite(spaceId: string, role: MemberRole, ttlMs?: number): Promise<InviteInfo> {
    if (this.currentAuth.kind === 'guest') {
      throw new Error('招待の作成にはログインが必要です。');
    }
    return createInvite(this.clients.db, this.currentAuth.uid, spaceId, role, ttlMs);
  }

  revokeInvite(spaceId: string, token: string): Promise<void> {
    return revokeInvite(this.clients.db, spaceId, token);
  }

  listMembers(spaceId: string): Promise<readonly MemberInfo[]> {
    return listMembers(this.clients.db, spaceId);
  }

  updateMemberRole(
    spaceId: string,
    memberUid: string,
    role: MemberRole,
  ): Promise<MemberInviteRevocationResult> {
    return updateMemberRole(this.clients.db, spaceId, memberUid, role);
  }

  async transferSpaceOwnership(spaceId: string, memberUid: string): Promise<void> {
    if (this.currentAuth.kind === 'guest') {
      throw new Error('オーナーのみ譲渡できます。');
    }
    await transferSpaceOwnership(this.clients.db, { spaceId, memberUid, ownerUid: this.currentAuth.uid });
  }

  removeMember(spaceId: string, memberUid: string): Promise<MemberInviteRevocationResult> {
    return removeMember(this.clients.db, spaceId, memberUid);
  }

  async joinWithInvite(spaceId: string, token: string, role: MemberRole): Promise<void> {
    if (this.currentAuth.kind === 'guest') {
      throw new Error('スペースに参加するにはログインが必要です。');
    }
    await joinWithInvite(this.clients.db, this.currentAuth.uid, spaceId, token, role);
  }

  async planLoginMigration(): Promise<LoginPlan> {
    assertCanCreateCloudSpace(this.currentAuth);
    const guestData = await this.guestStore.load();
    return planLogin(this.clients.db, this.currentAuth.uid, guestData);
  }

  async executeLoginMigration(
    choices: MigrationChoice | ReadonlyMap<string, MigrationChoice>,
  ): Promise<MigrationResult> {
    assertCanCreateCloudSpace(this.currentAuth);
    return executeLoginMigration(this.clients.db, this.currentAuth, this.guestStore, choices);
  }

  async loadUserPreferences(): Promise<Partial<UserPreferences> | null> {
    if (this.currentAuth.kind === 'guest') return null;
    return loadUserPreferencesFromFirestore(this.clients.db, this.currentAuth.uid);
  }

  async saveUserPreferences(prefs: Partial<UserPreferences>): Promise<void> {
    if (this.currentAuth.kind === 'guest') return;
    await saveUserPreferencesToFirestore(this.clients.db, this.currentAuth.uid, prefs);
  }

  async dispose(): Promise<void> {
    this.stopAuthObserver();
    this.authListeners.clear();
    await this.clients.dispose();
  }
}
