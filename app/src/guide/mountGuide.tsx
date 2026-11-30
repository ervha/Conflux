import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/parts-catalog/catalog.css';

export function mountGuide(page: ReactNode) {
  const root = document.getElementById('root');
  if (!root) throw new Error('#root が見つかりません');
  createRoot(root).render(page);
}
