import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { ReportDialog } from '@/reports/ReportDialog';
import type { SendReport } from '@/reports/reportDraft';
import { Button } from '@/components/ui/button';
import { ResearchFilterPanel } from './ResearchFilterPanel';
import { ResearchProgress } from './ResearchProgress';
import { ResearchStatusBadge } from './ResearchStatusBadge';
import { countContributions } from './contributions';
import { ResearchIdentity } from './ResearchIdentity';
import { ResearchDialog } from './ResearchDialog';
import { ResearchMaster } from './ResearchMaster';
import { loadResearchName } from './researchName';
import { initialConnectItems, type MasterItem, type ResearchRecords } from './researchRecords';
import type { ResearchStore } from './researchStore';
import { RESEARCH_KINDS } from './researchIds';
import {
  applyResearchRecords,
  filterResearchItems,
  type ResearchFilters,
  type ResearchItem,
} from './researchItems';

const PAGE_SIZE = 50;
const INITIAL_FILTERS: ResearchFilters = { kind: '', state: '', source: '', query: '' };
const COLUMNS = ['ID', 'パーツ名', '入手元', ...RESEARCH_KINDS];
const CELL = 'border-b border-cat-border px-3 py-2.5 align-top';
const ROW_CELL = 'min-w-0 lg:border-b lg:border-cat-border lg:px-3 lg:py-3 lg:align-top';

function ResearchRow({ item, onOpen }: { item: ResearchItem; onOpen: (id: string) => void }) {
  return (
    <tr role="row" className="grid cursor-pointer grid-cols-3 items-start gap-2 border-b border-cat-border p-3 last:border-b-0
      odd:bg-cat-surface even:bg-cat-surface-subtle hover:bg-cat-accent-surface focus-within:bg-cat-accent-surface
      transition-colors motion-reduce:transition-none lg:table-row lg:p-0" onClick={() => onOpen(item.id)}>
      <th role="rowheader" scope="row" className={`${ROW_CELL} col-span-3 whitespace-nowrap text-start font-normal`}>
        <Badge variant="outline" className="border-cat-border-strong font-mono text-cat-fg-muted">{item.id}</Badge>
      </th>
      <td role="cell" className={`${ROW_CELL} col-span-3 lg:w-[28%]`}>
        <button id={`research-row-${item.id}`} type="button" aria-haspopup="dialog"
          className="min-h-11 w-full rounded-sm text-start font-semibold wrap-anywhere text-cat-accent hover:underline
            focus-visible:outline-2 focus-visible:outline-cat-ring lg:min-h-0">
          {item.name}
        </button>
      </td>
      <td role="cell" className={`${ROW_CELL} col-span-3 lg:w-[17%]`}>
        <ul aria-label="入手元" className="flex flex-wrap gap-1">
          {item.sources.map((tag) => (
            <li key={tag}><Badge variant="outline" className="border-cat-border text-cat-fg-muted">{tag}</Badge></li>
          ))}
        </ul>
      </td>
      {item.sections.map(({ kind, state, assignee }) => (
        <td role="cell" key={kind} className={`${ROW_CELL} space-y-1 border-t border-cat-border pt-2 lg:border-t-0`}>
          <div aria-hidden="true" className="flex min-h-8 items-end text-xs leading-tight text-cat-fg-muted lg:hidden">{kind}</div>
          <ResearchStatusBadge state={state} />
          {assignee && <div className="wrap-anywhere text-xs text-cat-fg-muted">{assignee}</div>}
        </td>
      ))}
    </tr>
  );
}

export function ResearchPage({ items: base, store, connectionError, sendReport }: {
  items: readonly ResearchItem[];
  store?: ResearchStore;
  connectionError?: boolean;
  sendReport?: SendReport;
}) {
  const [name, setName] = useState(loadResearchName);
  const [records, setRecords] = useState<ResearchRecords>();
  const [master, setMaster] = useState<readonly MasterItem[]>();
  const [readFailed, setReadFailed] = useState(false);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [requestedPage, setPage] = useState(1);
  const [selection, setSelection] = useState<{ id: string; kind: ResearchFilters['kind']; version: number; open: boolean }>();
  const resultStatus = useRef<HTMLParagraphElement>(null);
  const items = useMemo(() => records ? applyResearchRecords(base, records) : base, [base, records]);
  const filtered = useMemo(() => filterResearchItems(items, filters), [items, filters]);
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

  function openItem(id: string) {
    setSelection((current) => ({ id, kind: filters.kind, version: (current?.version ?? 0) + 1, open: true }));
  }

  return (
    <>
      <header className="border-b border-cat-border bg-cat-surface">
        <nav aria-label="Conflux" className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3">
          <a className="font-semibold" href={import.meta.env.BASE_URL}>Conflux</a>
          <a className="text-sm text-cat-accent underline" href={`${import.meta.env.BASE_URL}parts/`}>
            パーツ仕様一覧
          </a>
          <ReportDialog sendReport={sendReport} />
        </nav>
      </header>
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <h1 className="text-2xl font-bold sm:text-3xl">クリエイティブスペース 実機調査一覧</h1>
        <section aria-labelledby="workflow-title" className="border-y border-cat-border py-3 text-sm">
          <h2 id="workflow-title" className="mb-2 font-semibold">調査の進め方</h2>
          <ol className="ms-5 list-decimal space-y-1">
            <li>一覧からパーツを開き、調査区分を選んで担当を表明する。</li>
            <li>実機で調べ、結果と証跡を記録する。</li>
            <li>担当者とは別の人が結果を検証する。</li>
            <li>3区分すべてが検証済みのパーツを進捗に数える。</li>
          </ol>
        </section>
        <ResearchProgress items={items} sections={sections} />

        <ResearchIdentity name={name} onSave={setName} />
        {(connectionError || readFailed) && (
          <p role="alert" className="text-sm">調査記録に接続できませんでした。ページを再読み込みしてください。</p>
        )}
        {store && !ready && !readFailed && <p className="text-sm">調査記録を読み込み中…</p>}
        <ResearchMaster kind="connect" items={master ?? initialConnectItems} store={store} ready={ready && !!name} />
        <ResearchMaster kind="category" items={master ?? []} store={store} ready={ready && !!name} />

        <section aria-labelledby="contributions-title" className="space-y-2 text-sm">
          <h2 id="contributions-title" className="text-lg font-semibold">協力者別の集計</h2>
          {contributions.length === 0 ? (
            <p className="text-cat-fg-muted">集計できる検証済みの記録はまだありません。</p>
          ) : (
            <>
              <p className="text-cat-fg-muted">検証済みの項目を、記録にある自己申告の名前ごとに集計しています。</p>
              <table className="w-full max-w-xl tabular-nums">
                <thead role="rowgroup" className="sr-only bg-cat-surface-subtle lg:not-sr-only">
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
        </section>

        <section aria-labelledby="items-title" className="space-y-3">
          <h2 id="items-title" className="text-lg font-semibold">調査項目</h2>
          <ResearchFilterPanel filters={filters} onChange={updateFilters} onReset={() => updateFilters(INITIAL_FILTERS)} />

          <p ref={resultStatus} tabIndex={-1} role="status"
            className="rounded-sm text-sm tabular-nums text-cat-fg-muted focus-visible:outline-2 focus-visible:outline-cat-ring">
            {filtered.length > 0
              ? `${filtered.length} 件中 ${start + 1}〜${Math.min(start + PAGE_SIZE, filtered.length)} 件を表示`
              : items.length ? '条件に一致する調査項目がありません。' : '調査台帳は準備中です。'}
          </p>

          {filtered.length > 0 && (
            <div role="region" aria-label="調査項目の表"
              className="overflow-hidden rounded-md border border-cat-border bg-cat-surface">
              <table role="table" className="block w-full text-start text-sm lg:table">
                <thead role="rowgroup" className="sr-only bg-cat-surface-subtle lg:not-sr-only">
                  <tr role="row">
                    {COLUMNS.map((column) => (
                      <th role="columnheader" key={column} scope="col" className={`${CELL} whitespace-nowrap text-start`}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody role="rowgroup" className="block lg:table-row-group">
                  {filtered.slice(start, start + PAGE_SIZE).map((item) => <ResearchRow key={item.id} item={item} onOpen={openItem} />)}
                </tbody>
              </table>
            </div>
          )}

          {pageCount > 1 && (
            <nav aria-label="調査項目のページ" className="flex items-center gap-3 text-sm">
              <Button type="button" variant="outline" className="min-h-11 border-cat-border-strong bg-cat-surface text-cat-fg hover:bg-cat-accent-surface hover:text-cat-accent-fg"
                disabled={page === 1} onClick={() => changePage(page - 1)}>前へ</Button>
              <span className="tabular-nums">{page} / {pageCount} ページ</span>
              <Button type="button" variant="outline" className="min-h-11 border-cat-border-strong bg-cat-surface text-cat-fg hover:bg-cat-accent-surface hover:text-cat-accent-fg"
                disabled={page === pageCount} onClick={() => changePage(page + 1)}>次へ</Button>
            </nav>
          )}
        </section>
        {selectedItem && selection && (
          <ResearchDialog key={selection.version} open={selection.open} part={selectedItem} initialKind={selection.kind || RESEARCH_KINDS[0]} name={name} store={store}
            master={master ?? initialConnectItems} ready={ready}
            onClose={() => setSelection((current) => current === selection ? { ...current, open: false } : current)}
            restoreFocus={() => (document.getElementById(`research-row-${selectedItem.id}`) ?? resultStatus.current)?.focus({ preventScroll: true })} />
        )}
      </main>
    </>
  );
}
