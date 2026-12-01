import '@xyflow/react/dist/style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isPracticeBoardFrame } from './guide/editorTour';
import { PracticeBoard } from './guide/PracticeBoard';
import { App } from './App.tsx';
import { resolveAppBaseUrl, parseInviteFromLocation } from './routing';
import { useSpaceStore } from './stores/useSpaceStore';
import { startBrowserTelemetry } from './telemetry/browser';
import { TelemetryBoundary } from './telemetry/TelemetryBoundary';
import './theme/theme.css';

let ownerPreview = false;
const telemetry = startBrowserTelemetry({
  page: () => parseInviteFromLocation(window.location, resolveAppBaseUrl()) ? 'invite' : 'editor',
  isPracticeBoard: isPracticeBoardFrame,
  isOwnerPreview: () => ownerPreview,
  authBucket: () => useSpaceStore.getState().auth.kind === 'guest' ? 'guest' : 'signed_in',
});

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <TelemetryBoundary onError={telemetry.recordBoundaryError}>
      {isPracticeBoardFrame()
        ? <PracticeBoard theme={new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light'} />
        : <App onOwnerPreviewChange={(active) => { ownerPreview = active; }} />}
    </TelemetryBoundary>
  </StrictMode>,
);
