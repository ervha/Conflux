import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { startBrowserTelemetry } from '@/telemetry/browser';
import { TelemetryBoundary } from '@/telemetry/TelemetryBoundary';
import type { TelemetryPage } from '@/telemetry/schema';
import '@/theme/reference.css';

export function mountGuide(page: ReactNode, pageKey: TelemetryPage) {
  const telemetry = startBrowserTelemetry({ page: () => pageKey });
  const root = document.getElementById('root');
  if (!root) throw new Error('#root が見つかりません');
  createRoot(root).render(<TelemetryBoundary onError={telemetry.recordBoundaryError}>{page}</TelemetryBoundary>);
}
