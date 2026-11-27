// P09 配線チェックリストの Zustand ストア。
// spaces/{sid}/data/checks を扱う ChecklistController を包み、編集権限と画面終了時の送信を管理する。
import { create } from 'zustand';
import {
  ChecklistController,
  type CheckMap,
  type CheckStorage,
  type QueuePolicy,
} from '@/data';

export interface OpenChecklistOptions {
  readonly canEdit: () => boolean;
  readonly policy?: QueuePolicy;
}

export interface ChecklistStoreState {
  readonly spaceId: string | null;
  readonly controller: ChecklistController | null;
  readonly checked: CheckMap;
  readonly loading: boolean;
  readonly error: unknown | null;

  openChecklist: (spaceId: string, storage: CheckStorage, options: OpenChecklistOptions) => Promise<void>;
  closeChecklist: () => void;
  toggle: (partId: string, rowId: string) => boolean;
  setMany: (entries: readonly { readonly partId: string; readonly rowId: string; readonly checked: boolean }[]) => void;
  flush: () => Promise<void>;
  clearError: () => void;
}

let openGeneration = 0;
let stopSubscription: (() => void) | null = null;
let stopLifecycle: (() => void) | null = null;

function attachLifecycle(ctrl: ChecklistController): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => undefined;
  const onVis = () => {
    if (document.visibilityState === 'hidden') void ctrl.flush().catch(() => undefined);
  };
  const onHide = () => {
    void ctrl.flush().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', onHide);
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', onHide);
  };
}

export const useChecklistStore = create<ChecklistStoreState>()((set, get) => ({
  spaceId: null,
  controller: null,
  checked: {},
  loading: false,
  error: null,

  openChecklist: async (spaceId, storage, options) => {
    const gen = ++openGeneration;
    stopSubscription?.();
    stopSubscription = null;
    stopLifecycle?.();
    stopLifecycle = null;
    const prev = get().controller;
    if (prev) {
      void prev.flush().catch(() => undefined);
      prev.close();
    }

    const controller = new ChecklistController(storage, {
      canEdit: options.canEdit,
      policy: options.policy,
      onError: (error) => {
        if (get().controller !== controller) return;
        set({ error });
      },
    });

    set({ spaceId, controller, checked: {}, loading: true, error: null });

    stopSubscription = controller.subscribe(() => {
      if (get().controller !== controller) return;
      set({ checked: controller.state() });
    });
    stopLifecycle = attachLifecycle(controller);

    try {
      const initial = await controller.load();
      if (gen !== openGeneration) {
        controller.close();
        return;
      }
      set({ checked: initial, loading: false, error: null });
    } catch (error) {
      if (gen !== openGeneration) {
        controller.close();
        return;
      }
      set({ loading: false, error });
    }
  },

  closeChecklist: () => {
    openGeneration += 1;
    stopSubscription?.();
    stopSubscription = null;
    stopLifecycle?.();
    stopLifecycle = null;
    const prev = get().controller;
    if (prev) {
      void prev.flush().catch(() => undefined);
      prev.close();
    }
    set({ spaceId: null, controller: null, checked: {}, loading: false, error: null });
  },

  toggle: (partId, rowId) => {
    const ctrl = get().controller;
    if (!ctrl) return false;
    return ctrl.toggle(partId, rowId);
  },

  setMany: (entries) => {
    const ctrl = get().controller;
    if (!ctrl) return;
    ctrl.setMany(entries);
  },

  flush: () => {
    const ctrl = get().controller;
    return ctrl ? ctrl.flush() : Promise.resolve();
  },

  clearError: () => set({ error: null }),
}));
