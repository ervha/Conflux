import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_CATALOG_FUZZY_SEARCH,
  loadLocalUserPreferences,
  saveLocalUserPreferences,
  USER_PREFS_STORAGE_KEY,
} from '@/data/localUserPreferences';
import { CHANNEL_RANGE, CUBE_TYPES, type CubeTypeId, formatChannel } from '@/domain';
import {
  buildCategoryGroups,
  buildConnectTypeCatalog,
  buildPartCatalog,
} from './buildCatalog';
import { CatalogSidebar } from './components/CatalogSidebar';
import { ConnectTypesAppendix } from './components/ConnectTypesAppendix';
import { FilterBar } from './components/FilterBar';
import { PartSpecArticle } from './components/PartSpecArticle';
import { DEFAULT_CATALOG_FILTER, filterParts, hasActiveFilter } from './filterCatalog';
import type { CatalogFilter } from './types';

function loadFuzzySearchPreference(): boolean {
  return loadLocalUserPreferences().catalogFuzzySearch ?? DEFAULT_CATALOG_FUZZY_SEARCH;
}

export function PartsCatalogPage() {
  const allParts = useMemo(() => buildPartCatalog(), []);
  const connectTypes = useMemo(() => buildConnectTypeCatalog(), []);
  const partLabelsById = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(CUBE_TYPES).map(([id, def]) => [id, def.label]),
      ) as Record<CubeTypeId, string>,
    [],
  );

  const [filter, setFilter] = useState<CatalogFilter>(DEFAULT_CATALOG_FILTER);
  const [fuzzySearch, setFuzzySearch] = useState(loadFuzzySearchPreference);
  useEffect(() => {
    const restorePreference = () => setFuzzySearch(loadFuzzySearchPreference());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === USER_PREFS_STORAGE_KEY || event.key === null) restorePreference();
    };
    window.addEventListener('pageshow', restorePreference);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('pageshow', restorePreference);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);
  const rankedResults = fuzzySearch && filter.query.trim() !== '';
  const filteredParts = useMemo(() => filterParts(allParts, filter, fuzzySearch), [allParts, filter, fuzzySearch]);
  const filteredGroups = useMemo(() => buildCategoryGroups(filteredParts), [filteredParts]);

  const handleFuzzySearchChange = (checked: boolean) => {
    setFuzzySearch(checked);
    saveLocalUserPreferences({ ...loadLocalUserPreferences(), catalogFuzzySearch: checked });
  };

  const resetFilter = () => setFilter(DEFAULT_CATALOG_FILTER);
  const filtering = hasActiveFilter(filter);

  return (
    <>
      <a
        href="#catalog-main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:border focus:border-border-strong focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground"
      >
        本文へ移動
      </a>

      <ReferencePageShell current="parts/" sidebarLabel="絞り込みと目次" sidebar={
        <>
          <FilterBar
            filter={filter}
            allParts={allParts}
            connectTypes={connectTypes}
            fuzzySearch={fuzzySearch}
            onFuzzySearchChange={handleFuzzySearchChange}
            onChange={setFilter}
            onReset={resetFilter}
          />
          <CatalogSidebar
            groups={filteredGroups}
            rankedResults={rankedResults}
            totalConnectTypes={connectTypes.length}
          />
        </>
      }>
        <ReferencePageMain
          id="catalog-main"
          tabIndex={-1}
          heading={<><span className="inline-block">クリエイティブスペース</span>{' '}<span className="inline-block">パーツ仕様一覧</span></>}
          description="パーツの種類、コネクトの送信条件と受信後の動作、パラメータの範囲と既定値を調べられます。"
        >
          <dl className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border pb-4 text-sm">
            <div className="flex items-baseline gap-2">
              <dt className="text-muted-foreground">パーツ種別</dt>
              <dd className="font-semibold tabular-nums text-foreground">{allParts.length} 種</dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-muted-foreground">チャンネル範囲</dt>
              <dd className="font-mono text-xs font-medium tabular-nums text-foreground">
                {formatChannel(CHANNEL_RANGE.min)}〜{formatChannel(CHANNEL_RANGE.max)}
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-muted-foreground">コネクト定義</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {connectTypes.length} 種
              </dd>
            </div>
          </dl>

          <div
            role="status"
            aria-live="polite"
            className="text-sm font-medium text-muted-foreground tabular-nums"
          >
            {filtering
              ? `表示中: ${filteredParts.length} / ${allParts.length} 種`
              : `全 ${allParts.length} 種を表示中`}
          </div>

          <div className="space-y-10">
            {filteredGroups.length === 0 ? (
              <Card asChild className="gap-0 p-4 shadow-none sm:p-6">
                <section aria-label="検索結果なし">
                  <h2 className="text-base font-semibold text-foreground">
                    条件に一致するパーツはありません
                  </h2>
                  <p className="mt-1.5 max-w-[68ch] text-sm text-muted-foreground">
                    {filter.query.trim() !== ''
                      ? `検索語「${filter.query.trim()}」と現在の絞り込み条件に一致するパーツが見つかりませんでした。`
                      : '選択中の分類・送受信動作の組み合わせに該当するパーツがありません。'}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={resetFilter}
                    className="mt-4 min-h-10 self-start"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>絞り込みを解除</span>
                  </Button>
                </section>
              </Card>
            ) : rankedResults ? (
              <section aria-label="検索結果" className="space-y-4">
                {filteredParts.map((part) => (
                  <PartSpecArticle key={part.id} part={part} />
                ))}
              </section>
            ) : (
              filteredGroups.map((group) => (
                <section
                  key={group.category}
                  id={`category-${group.category}`}
                  aria-labelledby={`category-heading-${group.category}`}
                  className="scroll-mt-20 space-y-4"
                >
                  <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2">
                    <h2
                      id={`category-heading-${group.category}`}
                      className="text-xl font-semibold text-foreground"
                    >
                      {group.label}
                    </h2>
                    <span className="font-mono text-xs whitespace-nowrap tabular-nums text-muted-foreground">
                      {group.parts.length} 種
                    </span>
                  </div>

                  <div className="space-y-4">
                    {group.parts.map((part) => (
                      <PartSpecArticle key={part.id} part={part} />
                    ))}
                  </div>
                </section>
              ))
            )}

            <ConnectTypesAppendix
              connectTypes={connectTypes}
              partLabelsById={partLabelsById}
              onPartSelect={(id) => {
                resetFilter();
                window.requestAnimationFrame(() => {
                  document.getElementById(`part-${id}`)?.scrollIntoView();
                });
              }}
            />
          </div>
        </ReferencePageMain>
      </ReferencePageShell>
    </>
  );
}
