import { create } from 'zustand';

/** 外枠（ヘッダーとサイドバー）の画面だけの状態。 */
type ShellState = {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
};

export const useShellStore = create<ShellState>()((set) => ({
  sidebarOpen: true,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
}));
