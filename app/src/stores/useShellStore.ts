import { create } from 'zustand';
import type { ThemePreference } from '@/data/userSettings';
import type { AppDialogKind } from '@/routing';

/** 外枠（ヘッダー・サイドバー・モーダル・テーマ設定）の画面だけの状態。 */
type ShellState = {
  sidebarOpen: boolean;
  themePreference: ThemePreference;
  activeDialog: AppDialogKind;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setThemePreference: (pref: ThemePreference) => void;
  setActiveDialog: (dialog: AppDialogKind) => void;
};

export const useShellStore = create<ShellState>()((set) => ({
  sidebarOpen: true,
  themePreference: 'light',
  activeDialog: 'none',
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setThemePreference: (themePreference) => set({ themePreference }),
  setActiveDialog: (activeDialog) => set({ activeDialog }),
}));
