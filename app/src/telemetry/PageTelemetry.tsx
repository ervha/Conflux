import { useEffect, useRef } from 'react';
import { recordGaPageView, recordTelemetryEvent } from './browser';
import type { TelemetryEvent, TelemetryPage } from './schema';

const PAGE_VIEW_EVENT: Readonly<Record<TelemetryPage, TelemetryEvent>> = {
  editor: 'page_editor',
  invite: 'page_invite',
  parts: 'page_parts',
  help: 'page_help',
  changelog: 'page_changelog',
  research: 'page_research',
  sitemap: 'page_sitemap',
  privacy: 'page_privacy',
  terms: 'page_terms',
};

/** 各ページの初回表示（またはページ切替後の表示完了）を 1 回だけ記録する。 */
export function PageTelemetry({ page }: { readonly page: TelemetryPage }) {
  const recordedPage = useRef<TelemetryPage | null>(null);

  useEffect(() => {
    if (recordedPage.current === page) return;
    recordedPage.current = page;
    recordTelemetryEvent(PAGE_VIEW_EVENT[page]);
    recordGaPageView(page);
  }, [page]);

  return null;
}
