import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/theme/reference.css';

export function mountGuide(page: ReactNode) {
  const root = document.getElementById('root');
  if (!root) throw new Error('#root が見つかりません');
  createRoot(root).render(page);
}
