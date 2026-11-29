import { useEffect, useMemo, useState } from 'react';
import { countContributions } from './contributions';
import { ResearchIdentity } from './ResearchIdentity';
import { ResearchDialog } from './ResearchDialog';
import { ResearchMaster } from './ResearchMaster';
import { loadResearchName } from './researchName';
import { initialConnectItems, type MasterItem, type ResearchRecords } from './researchRecords';
import type { ResearchStore } from './researchStore';
import {
  applyResearchRecords,
  filterResearchItems,
  RESEARCH_KINDS,
  RESEARCH_STATES,
  type ResearchFilters,
  type ResearchItem,
} from './researchItems';

const PAGE_SIZE = 50;
const INITIAL_FILTERS: ResearchFilters = { kind: '', state: '', source: '', query: '' };
const COLUMNS = [
  'ID', 'パーツ名', '入手元', '確認の種類', '確認内容', '方法',
  '回転', 'スケール', 'カラー', 'カテゴリー', '担当者', '状態', '証跡', '検証者', '日付', 'GP', 'SG',
];
const CELL = 'border-b border-cat-border px-3 py-2.5 align-top';
const CONTROL = 'min-h-10 w-full rounded border border-cat-border-strong bg-cat-surface px-3';

function ResearchFilter<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly T[];
  value: T | '';
  onChange: (value: T | '') => void;
}) {
  return (
    <label className="grid gap-1">
      {label}
      <select className={CONTROL} value={value} onChange={(event) => {
        onChange(options.find((option) => option === event.target.value) ?? '');
      }}>
        <option value="">すべて</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  );
}

function ResearchRow({ item, onOpen }: { item: ResearchItem; onOpen: (id: string) => void }) {
  const result = item.record && 'result' in item.record ? item.record.result : undefined;
  const detail = result?.kind === '詳細確認' ? result : undefined;
  const categories = result?.kind === 'カテゴリー確認' ? result.categories : undefined;
  return (
    <tr className="cursor-pointer even:bg-cat-surface-subtle hover:bg-cat-surface-subtle"
      onClick={() => onOpen(item.id)}>
      <th scope="row" className={`${CELL} whitespace-nowrap text-start font-mono`}>{item.id}</th>
      <td className={`${CELL} min-w-36 font-medium`}>
        <button id={`research-row-${item.id}`} type="button" aria-haspopup="dialog"
          className="text-start text-cat-accent underline underline-offset-2">
          {item.name}
        </button>
      </td>
      <td className={`${CELL} min-w-24`}>
        <ul aria-label="入手元" className="flex flex-wrap gap-1">
          {item.sources.map((tag) => (
            <li key={tag} className="whitespace-nowrap rounded-md border border-cat-border bg-cat-surface-subtle px-2 py-0.5">{tag}</li>
          ))}
        </ul>
      </td>
      <td className={`${CELL} whitespace-nowrap`}>{item.kind}</td>
      <td className={`${CELL} min-w-36`}>{item.content}</td>
      <td className={`${CELL} min-w-64`}>{item.method}</td>
      <td className={`${CELL} whitespace-nowrap`}>{detail?.rotation ?? '—'}</td>
      <td className={`${CELL} whitespace-nowrap`}>{detail?.scale ?? '—'}</td>
      <td className={`${CELL} whitespace-nowrap`}>{detail?.color ?? '—'}</td>
      <td className={CELL}>{categories ? categories.map(({ label }) => label).join('、') || '該当なし' : '—'}</td>
      <td className={CELL}>{item.assignee ?? '—'}</td>
      <td className={`${CELL} whitespace-nowrap`}>
        <span className={item.state === '検証済み' ? 'font-medium text-cat-status-verified-fg' : ''}>
          {item.state}
        </span>
      </td>
      <td className={`${CELL} max-w-60 wrap-anywhere`}>{item.evidence ?? '—'}</td>
      <td className={CELL}>{item.verifier ?? '—'}</td>
      <td className={`${CELL} whitespace-nowrap`}>{item.date ?? '—'}</td>
      <td className={`${CELL} text-end tabular-nums`}>{item.gp ?? '—'}</td>
      <td className={`${CELL} text-end tabular-nums`}>{item.sg ?? '—'}</td>
    </tr>
  );
}

export function ResearchPage({ items: base, store, connectionError }: {
  items: readonly ResearchItem[];
  store?: ResearchStore;
  connectionError?: boolean;
}) {
  const [name, setName] = useState(loadResearchName);
  const [records, setRecords] = useState<ResearchRecords>();
  const [master, setMaster] = useState<readonly MasterItem[]>();
  const [readFailed, setReadFailed] = useState(false);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [requestedPage, setPage] = useState(1);
  const [selection, setSelection] = useState<{ id: string }>();
  const items = useMemo(() => records ? applyResearchRecords(base, records) : base, [base, records]);
  const sources = useMemo(() => Array.from(new Set(base.flatMap((item) => item.sources)))
    .sort((left, right) => left.localeCompare(right, 'ja')), [base]);
  const filtered = useMemo(() => filterResearchItems(items, filters), [items, filters]);
  const contributions = useMemo(() => countContributions(items), [items]);
  const verified = items.filter((item) => item.state === '検証済み').length;
  const details = items.filter((item) => item.kind === '詳細確認');
  const descriptions = details.filter((item) => !item.detailConfirmed);
  const checkedDescriptions = descriptions.filter((item) => item.state === '検証済み').length;
  const checkedAttributes = details.filter((item) => item.record?.state === '検証済み').length;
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

  function updateFilter<Key extends keyof ResearchFilters>(key: Key, value: ResearchFilters[Key]) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  }

  return (
    <>
      <header className="border-b border-cat-border bg-cat-surface">
        <nav aria-label="Conflux" className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3">
          <a className="font-semibold" href={import.meta.env.BASE_URL}>Conflux</a>
          <a className="text-sm text-cat-accent underline" href={`${import.meta.env.BASE_URL}parts/`}>
            パーツ仕様一覧
          </a>
        </nav>
      </header>
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <h1 className="text-2xl font-bold sm:text-3xl">クリエイティブスペース 実機調査一覧</h1>
        <section aria-labelledby="workflow-title" className="border-y border-cat-border py-3 text-sm">
          <h2 id="workflow-title" className="mb-2 font-semibold">調査の進め方</h2>
          <ol className="ms-5 list-decimal space-y-1">
            <li>一覧から調査項目を開き、担当を表明する。</li>
            <li>実機で調べ、結果と証跡を記録する。</li>
            <li>担当者とは別の人が結果を検証する。</li>
            <li>検証済みの項目だけを進捗に数える。</li>
          </ol>
          <p className="mt-3 font-semibold tabular-nums">検証済み {verified} / {items.length} 件</p>
          <ul className="mt-1 space-y-1 tabular-nums">
            <li>説明文の追加調査 検証済み {checkedDescriptions} / {descriptions.length} 件（確認済み {details.length - descriptions.length} 件）</li>
            <li>回転・スケール・カラー 検証済み {checkedAttributes} / {details.length} 件</li>
          </ul>
        </section>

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
                <thead className="bg-cat-surface-subtle">
                  <tr>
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
          <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1">
              キーワード
              <input type="search" className={CONTROL} value={filters.query}
                onChange={(event) => updateFilter('query', event.target.value)} />
            </label>
            <ResearchFilter label="確認の種類" options={RESEARCH_KINDS} value={filters.kind}
              onChange={(value) => updateFilter('kind', value)} />
            <ResearchFilter label="状態" options={RESEARCH_STATES} value={filters.state}
              onChange={(value) => updateFilter('state', value)} />
            <ResearchFilter label="入手元カテゴリ" options={sources} value={filters.source}
              onChange={(value) => updateFilter('source', value)} />
          </div>

          <p role="status" className="text-sm tabular-nums text-cat-fg-muted">
            {filtered.length > 0
              ? `${filtered.length} 件中 ${start + 1}〜${Math.min(start + PAGE_SIZE, filtered.length)} 件を表示`
              : items.length ? '条件に一致する調査項目がありません。' : '調査台帳は準備中です。'}
          </p>

          {filtered.length > 0 && (
            <div role="region" aria-label="調査項目の表" tabIndex={0}
              className="overflow-x-auto rounded border border-cat-border bg-cat-surface focus-visible:outline-2 focus-visible:outline-cat-ring">
              <table className="w-full text-start text-sm">
                <thead className="bg-cat-surface-subtle">
                  <tr>
                    {COLUMNS.map((column) => (
                      <th key={column} scope="col" className={`${CELL} whitespace-nowrap text-start`}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.slice(start, start + PAGE_SIZE).map((item) => <ResearchRow key={item.id} item={item} onOpen={(id) => setSelection({ id })} />)}
                </tbody>
              </table>
            </div>
          )}

          {pageCount > 1 && (
            <nav aria-label="調査項目のページ" className="flex items-center gap-3 text-sm">
              <button type="button" className="rounded border border-cat-border-strong px-3 py-2 disabled:opacity-50"
                disabled={page === 1} onClick={() => setPage(page - 1)}>前へ</button>
              <span className="tabular-nums">{page} / {pageCount} ページ</span>
              <button type="button" className="rounded border border-cat-border-strong px-3 py-2 disabled:opacity-50"
                disabled={page === pageCount} onClick={() => setPage(page + 1)}>次へ</button>
            </nav>
          )}
        </section>
        {selectedItem && (
          <ResearchDialog key={selectedItem.id} item={selectedItem} name={name} store={store}
            master={master ?? initialConnectItems} ready={ready}
            onClose={() => setSelection((current) => current === selection ? undefined : current)}
            restoreFocus={() => document.getElementById(`research-row-${selectedItem.id}`)?.focus({ preventScroll: true })} />
        )}
      </main>
    </>
  );
}
