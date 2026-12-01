import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PartsCatalogPage } from './PartsCatalogPage';
import { startBrowserTelemetry } from '@/telemetry/browser';
import { TelemetryBoundary } from '@/telemetry/TelemetryBoundary';
import '@/theme/reference.css';

const telemetry = startBrowserTelemetry({ page: () => 'parts' });

const root = document.getElementById('root');
if (!root) throw new Error('#root が見つかりません');

createRoot(root).render(
  <StrictMode>
    <TelemetryBoundary onError={telemetry.recordBoundaryError}>
      <PartsCatalogPage />
    </TelemetryBoundary>
  </StrictMode>,
);
