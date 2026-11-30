import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PartsCatalogPage } from './PartsCatalogPage';
import '@/theme/reference.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <PartsCatalogPage />
  </StrictMode>,
);
