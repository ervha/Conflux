// P10 編集・データ状態の Zustand ストア。
// 画面の表示状態（useShellStore）とは分離し、データの変更だけが保存を起こす。
import { create } from 'zustand';
import { checkPart, type PartIssue } from '@/domain';
import type { VersionMetadata, VersionStorage } from '@/versions/storage';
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
import { recordTelemetryEvent } from '@/telemetry/browser';
import type { TelemetryEvent } from '@/telemetry/schema';

const COMMAND_TELEMETRY: Partial<Record<Command['type'], TelemetryEvent>> = {
  addPart: 'part_add',
  editPart: 'part_edit',
  duplicatePart: 'part_duplicate',
  deletePart: 'part_delete',
  bulkDelete: 'part_delete',
  connectParts: 'part_connect_drag',
  autoLayout: 'auto_layout',
  applyTemplate: 'template_apply',
};

interface VersionPreview {
  readonly version: Pick<VersionMetadata, 'id' | 'name'>;
  readonly content: SpaceContent;
  readonly partIssues: ReadonlyMap<string, readonly PartIssue[]>;
}

interface OpenSpaceOptions extends SpaceSessionOptions {
  readonly versions?: VersionStorage | null;
}

export interface SpaceStoreState {
  auth: AuthState;
  canCreateCloudSpace: boolean;
  spaces: readonly SpaceListItem[];
  session: SpaceSession | null;
  spaceId: string | null;
  role: Role | null;
  canEdit: boolean;
  content: SpaceContent;
  versionPreview: VersionPreview | null;
  versions: VersionStorage | null;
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
  openSession: (handle: SpaceHandle, options?: OpenSpaceOptions) => Promise<SpaceSession>;
  openVersionPreview: (version: VersionPreview['version']) => Promise<void>;
  closeVersionPreview: () => void;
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
let previewRequest = 0;

export const selectBoardContent = (state: SpaceStoreState) => state.versionPreview?.content ?? state.content;

function projectSession(session: SpaceSession, preview: VersionPreview | null) {
  return {
    session,
    spaceId: session.spaceId,
    role: session.role,
    canEdit: !preview && session.canEdit,
    content: session.view(),
    history: session.history(),
    partIssues: session.partIssues(),
    malformedParts: new Map(session.malformedParts()),
    saveStatus: session.saveStatus(),
    lastError: session.lastError,
    canUndo: !preview && session.canUndo,
    canRedo: !preview && session.canRedo,
  };
}

const RESET_SESSION_FIELDS = {
  session: null,
  spaceId: null,
  role: null,
  canEdit: false,
  content: EMPTY_CONTENT,
  versionPreview: null,
  versions: null,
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

  openSession: async (handle, { versions = null, ...options } = {}) => {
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
      set(projectSession(session, get().versionPreview));
    });
    set({ ...projectSession(session, null), versions, lastUndoSkipped: [] });
    return session;
  },

  openVersionPreview: async (version) => {
    const { session, versions } = get();
    if (!session || !versions) throw new Error('このスペースに保存された版はありません。');
    const request = ++previewRequest;
    const isCurrent = () => get().session === session && request === previewRequest;

    try {
      const content = await versions.loadPayload(version.id);
      if (!isCurrent()) return;
      if (!content) throw new Error('保存された版が見つかりません。');
      const partIssues = new Map<string, readonly PartIssue[]>();
      for (const [id, part] of content.parts) {
        const checked = checkPart(part);
        if (!checked.ok) partIssues.set(id, checked.issues);
      }
      const versionPreview = { version, content, partIssues };
      set({ ...projectSession(session, versionPreview), versionPreview });
      recordTelemetryEvent('version_preview');
    } catch (error) {
      if (isCurrent()) throw error;
    }
  },

  closeVersionPreview: () => {
    previewRequest += 1;
    const { session, versionPreview } = get();
    if (session && versionPreview) set({ ...projectSession(session, null), versionPreview: null });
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
    if (get().versionPreview) throw new Error('版のプレビューは読み取り専用です。');
    const res = session.dispatch(command);
    if (res.stats.docWrites > 0) {
      const event = COMMAND_TELEMETRY[command.type];
      if (event) recordTelemetryEvent(event);
    }
    return res;
  },

  undo: () => {
    const session = get().session;
    if (!session || get().versionPreview) return null;
    const res = session.undo();
    if (res) {
      set({ lastUndoSkipped: res.skipped });
      if (res.stats.docWrites > 0) recordTelemetryEvent('undo_redo');
    }
    return res;
  },

  redo: () => {
    const session = get().session;
    if (!session || get().versionPreview) return null;
    const res = session.redo();
    if (res) {
      set({ lastUndoSkipped: res.skipped });
      if (res.stats.docWrites > 0) recordTelemetryEvent('undo_redo');
    }
    return res;
  },

  rewindTo: async (target) => {
    const session = get().session;
    if (!session || get().versionPreview) return null;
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
