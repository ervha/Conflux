// P10 編集・データ状態の Zustand ストア。
// 画面の表示状態（useShellStore）とは分離し、データの変更だけが保存を起こす。
import { create } from 'zustand';
import type { PartIssue } from '@/domain';
import { canCreateCloudSpace, type AuthState } from '@/data/auth';
import type { Command } from '@/data/commands';
import type { DiffHistoryEntry, RewindTarget } from '@/data/diffHistory';
import type { SpaceHandle } from '@/data/handle';
import {
  EMPTY_CONTENT,
  type Role,
  type SpaceContent,
  type SpaceListItem,
  type SyncStatus,
} from '@/data/model';
import {
  SpaceSession,
  type DispatchResult,
  type RewindResult,
  type SpaceSessionOptions,
  type UndoResult,
} from '@/data/session';

export interface SpaceStoreState {
  auth: AuthState;
  canCreateCloudSpace: boolean;
  spaces: readonly SpaceListItem[];
  session: SpaceSession | null;
  spaceId: string | null;
  role: Role | null;
  canEdit: boolean;
  content: SpaceContent;
  history: readonly DiffHistoryEntry[];
  partIssues: ReadonlyMap<string, readonly PartIssue[]>;
  malformedParts: ReadonlyMap<string, readonly PartIssue[]>;
  saveStatus: SyncStatus;
  lastError: unknown | null;
  canUndo: boolean;
  canRedo: boolean;
  lastUndoSkipped: readonly string[];

  setAuth: (auth: AuthState) => void;
  setSpaces: (spaces: readonly SpaceListItem[]) => void;
  openSession: (handle: SpaceHandle, options?: SpaceSessionOptions) => Promise<SpaceSession>;
  closeSession: () => void;
  dispatch: (command: Command) => DispatchResult;
  undo: () => UndoResult | null;
  redo: () => UndoResult | null;
  rewindTo: (target: RewindTarget) => Promise<RewindResult | null>;
  refreshHistory: () => Promise<void>;
  flush: () => void;
  clearError: () => void;
}

let activeSub: (() => void) | null = null;
let openGeneration = 0;

function projectSession(session: SpaceSession) {
  return {
    session,
    spaceId: session.spaceId,
    role: session.role,
    canEdit: session.canEdit,
    content: session.view(),
    history: session.history(),
    partIssues: session.partIssues(),
    malformedParts: new Map(session.malformedParts()),
    saveStatus: session.saveStatus(),
    lastError: session.lastError,
    canUndo: session.canUndo,
    canRedo: session.canRedo,
  };
}

const RESET_SESSION_FIELDS = {
  session: null,
  spaceId: null,
  role: null,
  canEdit: false,
  content: EMPTY_CONTENT,
  history: [] as readonly DiffHistoryEntry[],
  partIssues: new Map<string, readonly PartIssue[]>(),
  malformedParts: new Map<string, readonly PartIssue[]>(),
  saveStatus: 'saved' as SyncStatus,
  lastError: null,
  canUndo: false,
  canRedo: false,
  lastUndoSkipped: [] as readonly string[],
};

export const useSpaceStore = create<SpaceStoreState>()((set, get) => ({
  auth: { kind: 'guest' },
  canCreateCloudSpace: false,
  spaces: [],
  ...RESET_SESSION_FIELDS,

  setAuth: (auth) => set({ auth, canCreateCloudSpace: canCreateCloudSpace(auth) }),
  setSpaces: (spaces) => set({ spaces }),

  openSession: async (handle, options = {}) => {
    const gen = ++openGeneration;
    activeSub?.();
    activeSub = null;
    get().session?.close();
    set(RESET_SESSION_FIELDS);

    const session = await SpaceSession.open(handle, options);
    if (gen !== openGeneration) {
      session.close();
      throw new Error('別のスペースへ切り替わりました。');
    }

    activeSub = session.subscribe(() => {
      if (get().session !== session) return;
      set(projectSession(session));
    });
    set({ ...projectSession(session), lastUndoSkipped: [] });
    return session;
  },

  closeSession: () => {
    openGeneration += 1;
    activeSub?.();
    activeSub = null;
    get().session?.close();
    set(RESET_SESSION_FIELDS);
  },

  dispatch: (command) => {
    const session = get().session;
    if (!session) throw new Error('スペースが開かれていません。');
    return session.dispatch(command);
  },

  undo: () => {
    const session = get().session;
    if (!session) return null;
    const res = session.undo();
    if (res) set({ lastUndoSkipped: res.skipped });
    return res;
  },

  redo: () => {
    const session = get().session;
    if (!session) return null;
    const res = session.redo();
    if (res) set({ lastUndoSkipped: res.skipped });
    return res;
  },

  rewindTo: async (target) => {
    const session = get().session;
    if (!session) return null;
    const res = await session.rewindTo(target);
    set({ lastUndoSkipped: res.skipped });
    return res;
  },

  refreshHistory: async () => {
    const session = get().session;
    if (!session) return;
    await session.refreshHistory();
  },

  flush: () => {
    get().session?.flush();
  },

  clearError: () => {
    get().session?.clearError();
    set({ lastError: null });
  },
}));
