import '@xyflow/react/dist/style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isPracticeBoardFrame } from './guide/editorTour';
import { PracticeBoard } from './guide/PracticeBoard';
import { App } from './App.tsx';
import './theme/theme.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    {isPracticeBoardFrame()
      ? <PracticeBoard theme={new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light'} />
      : <App />}
  </StrictMode>,
);
