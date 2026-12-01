import { ReferenceSection } from '@/shell/ReferenceSection';
import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { PageSettingsDialog } from '@/shell/PageSettingsDialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SendReport } from '@/reports/reportDraft';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ResearchFilterPanel } from './ResearchFilterPanel';
import { ResearchProgress, ResearchVerificationProgress } from './ResearchProgress';
import { ResearchTable } from './ResearchTable';
import { countContributions } from './contributions';
import { ResearchIdentity } from './ResearchIdentity';
import { ResearchDialog } from './ResearchDialog';
import { ResearchMaster } from './ResearchMaster';
import { loadResearchName } from './researchName';
import { initialConnectItems, initialSubcategoryItems, type MasterItem, type ResearchRecords } from './researchRecords';
import type { ResearchStore } from './researchStore';
import { RESEARCH_KINDS } from './researchIds';
import {
  applyResearchRecords,
  filterResearchItems,
  type ResearchFilters,
  type ResearchItem,
} from './researchItems';

const INITIAL_MASTER = [...initialConnectItems, ...initialSubcategoryItems];
const PAGE_SIZE = 50;
const INITIAL_FILTERS: ResearchFilters = { kind: '', state: '', source: '', query: '' };
const CELL = 'border-b border-border px-3 py-2.5 align-top';

export function ResearchPage({ items: base, store, connectionError, accountControls, sendReport }: {
  items: readonly ResearchItem[];
  store?: ResearchStore;
  connectionError?: boolean;
  accountControls?: React.ReactNode;
  sendReport?: SendReport;
}) {
  const [name, setName] = useState(loadResearchName);
  const [records, setRecords] = useState<ResearchRecords>();
  const [master, setMaster] = useState<readonly MasterItem[]>();
  const [readFailed, setReadFailed] = useState(false);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [requestedPage, setPage] = useState(1);
  const [selection, setSelection] = useState<{ id: string; triggerId: string; kind: ResearchFilters['kind']; version: number; open: boolean }>();
  const resultStatus = useRef<HTMLParagraphElement>(null);
  const items = useMemo(() => records ? applyResearchRecords(base, records) : base, [base, records]);
  const priorityItems = useMemo(() => items.filter(({ priority }) => priority), [items]);
  const filtered = useMemo(() => filterResearchItems(items, filters), [items, filters]);
  const filteredPriorityItems = useMemo(() => filtered.filter(({ priority }) => priority), [filtered]);
  const sections = useMemo(() => items.flatMap((item) => item.sections), [items]);
  const contributions = useMemo(() => countContributions(sections), [sections]);
  const pageCount = Math.ceil(filtered.length / PAGE_SIZE);
  const page = Math.min(requestedPage, pageCount || 1);
  const start = (page - 1) * PAGE_SIZE;
  const selectedItem = selection && items.find((item) => item.id === selection.id);
  const ready = !!(store && records && master && !readFailed);

  useEffect(() => {
    if (!store) return;
    const fail = () => setReadFailed(true);
    const stopRecords = store.subscribeRecords(setRecords, fail);
    const stopMaster = store.subscribeMaster(setMaster, fail);
    return () => {
      stopRecords();
      stopMaster();
    };
  }, [store]);

  function updateFilters(next: ResearchFilters) {
    setFilters(next);
    setPage(1);
  }

  function changePage(next: number) {
    setPage(next);
    resultStatus.current?.focus();
  }

  function openItem(id: string, triggerId: string, kind: ResearchFilters['kind'] = '') {
    setSelection((current) => ({ id, triggerId, kind, version: (current?.version ?? 0) + 1, open: true }));
  }

  const pageActions = (store?.isAdmin || accountControls) ? (
    <>
      {store?.isAdmin && <Badge variant="info" className="min-h-7 px-2.5 text-xs">管理者モード</Badge>}
      {accountControls && (
        <PageSettingsDialog
          title="調査設定"
          description="管理者アカウントでのサインイン・サインアウトを行います。"
          triggerLabel="調査設定"
        >
          {accountControls}
        </PageSettingsDialog>
      )}
    </>
  ) : undefined;

  return (
    <ReferencePageShell current="research/" sendReport={sendReport} sidebarLabel="調査の絞り込みと進捗" sidebar={
      <>
        <ResearchFilterPanel filters={filters} onChange={updateFilters} onReset={() => updateFilters(INITIAL_FILTERS)} />
        <ResearchProgress items={items} sections={sections} />
      </>
    }>
      <ReferencePageMain
        heading={<><span className="inline-block">クリエイティブスペース</span>{' '}<span className="inline-block">実機調査一覧</span></>}
        actions={pageActions}
      >
        <ReferenceSection headingId="workflow-title" heading="調査の進め方" className="text-sm">
          <ol className="ms-5 list-decimal space-y-1 text-pretty">
            <li>一覧からパーツを開き、調査区分を選んで担当を表明する。</li>
            <li>実機で調べ、結果と証跡を記録する。</li>
            <li>担当者とは別の人が結果を検証する。</li>
            <li>3区分すべてが検証済みのパーツを進捗に数える。</li>
          </ol>
        </ReferenceSection>

        {!store?.isAdmin && <ResearchIdentity name={name} onSave={setName} />}
        {(connectionError || readFailed) && (
          <p role="alert" className="text-sm">調査記録に接続できませんでした。ページを再読み込みしてください。</p>
        )}
        {store && !ready && !readFailed && <p className="text-sm">調査記録を読み込み中…</p>}
        {filteredPriorityItems.length > 0 && (
          <ReferenceSection headingId="priority-title" heading="優先調査" className="text-sm">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <ResearchVerificationProgress items={priorityItems} showCompletion />
            </div>
            <ResearchTable items={filteredPriorityItems} label="優先調査の表" onOpen={openItem} />
          </ReferenceSection>
        )}

        <ResearchMaster kind="connect" items={master ?? INITIAL_MASTER} store={store} ready={ready && !store?.isAdmin && !!name} />
        <ResearchMaster kind="category" items={master ?? INITIAL_MASTER} store={store} ready={ready && !store?.isAdmin && !!name} />

        <ReferenceSection headingId="contributions-title" heading="協力者別の集計" className="text-sm">
          {contributions.length === 0 ? (
            <p className="text-muted-foreground">集計できる検証済みの記録はまだありません。</p>
          ) : (
            <>
              <p className="text-muted-foreground">検証済みの項目を、記録にある自己申告の名前ごとに集計しています。</p>
              <table className="w-full max-w-xl tabular-nums">
                <thead role="rowgroup" className="sr-only bg-surface-subtle lg:not-sr-only">
                  <tr role="row">
                    <th scope="col" className={`${CELL} text-start`}>名前</th>
                    <th scope="col" className={`${CELL} text-end`}>検証済み</th>
                    <th scope="col" className={`${CELL} text-end`}>調査</th>
                    <th scope="col" className={`${CELL} text-end`}>検証</th>
                  </tr>
                </thead>
                <tbody>
                  {contributions.map(({ name, verified, researched, reviewed }) => (
                    <tr key={name}>
                      <th scope="row" className={`${CELL} text-start wrap-anywhere`}>{name}</th>
                      <td className={`${CELL} text-end font-semibold`}>{verified}</td>
                      <td className={`${CELL} text-end`}>{researched}</td>
                      <td className={`${CELL} text-end`}>{reviewed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </ReferenceSection>

        <ReferenceSection headingId="items-title" heading="調査項目" className="text-sm">

          <p ref={resultStatus} tabIndex={-1} role="status"
            className="rounded-sm text-sm tabular-nums text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
            {filtered.length > 0
              ? `${filtered.length} 件中 ${start + 1}〜${Math.min(start + PAGE_SIZE, filtered.length)} 件を表示`
              : items.length ? '条件に一致する調査項目がありません。' : '調査台帳は準備中です。'}
          </p>

          {filtered.length > 0 && (
            <ResearchTable items={filtered.slice(start, start + PAGE_SIZE)} label="調査項目の表"
              onOpen={(id, triggerId) => openItem(id, triggerId, filters.kind)} />
          )}

          {pageCount > 1 && (
            <nav aria-label="調査項目のページ" className="flex flex-wrap items-center gap-3 text-sm">
              <Button type="button" variant="outline" className="min-h-11"
                disabled={page === 1} onClick={() => changePage(page - 1)}>前へ</Button>
              <span className="tabular-nums">{page} / {pageCount} ページ</span>
              <Button type="button" variant="outline" className="min-h-11"
                disabled={page === pageCount} onClick={() => changePage(page + 1)}>次へ</Button>
            </nav>
          )}
        </ReferenceSection>
        {selectedItem && selection && (
          <ResearchDialog key={selection.version} open={selection.open} part={selectedItem} initialKind={selection.kind || RESEARCH_KINDS[0]} name={name} store={store}
            master={master ?? INITIAL_MASTER} ready={ready}
            onClose={() => setSelection((current) => current === selection ? { ...current, open: false } : current)}
            restoreFocus={() => (document.getElementById(selection.triggerId) ?? resultStatus.current)?.focus({ preventScroll: true })} />
        )}
      </ReferencePageMain>
    </ReferencePageShell>
  );
}
