import { Moon, RotateCcw, Sun } from 'lucide-react';
import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  loadLocalUserPreferences,
  resolveThemeMode,
  saveLocalUserPreferences,
  watchSystemTheme,
  type ThemePreference,
} from '@/data/localUserPreferences';
import { CHANNEL_RANGE, CUBE_TYPES, type CubeTypeId, formatChannel } from '@/domain';
import {
  buildCategoryGroups,
  buildConnectTypeCatalog,
  buildPartCatalog,
  countByVerificationStatus,
} from './buildCatalog';
import { CatalogSidebar, CompactCatalogContents } from './components/CatalogSidebar';
import { ConnectTypesAppendix } from './components/ConnectTypesAppendix';
import { FilterBar } from './components/FilterBar';
import { PartSpecArticle } from './components/PartSpecArticle';
import { DEFAULT_CATALOG_FILTER, filterParts, hasActiveFilter } from './filterCatalog';
import type { CatalogFilter } from './types';

export function PartsCatalogPage() {
  const allParts = useMemo(() => buildPartCatalog(), []);
  const connectTypes = useMemo(() => buildConnectTypeCatalog(), []);
  const statusCounts = useMemo(() => countByVerificationStatus(allParts), [allParts]);
  const partLabelsById = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(CUBE_TYPES).map(([id, def]) => [id, def.label]),
      ) as Record<CubeTypeId, string>,
    [],
  );

  const [filter, setFilter] = useState<CatalogFilter>(DEFAULT_CATALOG_FILTER);
  const [theme, setTheme] = useState<ThemePreference>(() => loadLocalUserPreferences().theme);
  const isDark = useSyncExternalStore(watchSystemTheme, () => resolveThemeMode(theme) === 'dark');

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const filteredParts = useMemo(() => filterParts(allParts, filter), [allParts, filter]);
  const filteredGroups = useMemo(() => buildCategoryGroups(filteredParts), [filteredParts]);

  const baseHref = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;

  const toggleTheme = () => {
    const root = document.documentElement;
    root.classList.add('catalog-theme-switching');
    const nextTheme = isDark ? 'light' : 'dark';
    saveLocalUserPreferences({
      ...loadLocalUserPreferences(),
      theme: nextTheme,
      catalogThemeOverride: true,
    });
    setTheme(nextTheme);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove('catalog-theme-switching');
      });
    });
  };

  const resetFilter = () => setFilter(DEFAULT_CATALOG_FILTER);
  const filtering = hasActiveFilter(filter);

  return (
    <div className="min-h-dvh bg-cat-bg text-cat-fg">
      <a
        href="#catalog-main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:border focus:border-cat-border-strong focus:bg-cat-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-cat-fg"
      >
        本文へ移動
      </a>

      <header className="catalog-header sticky top-0 z-40 border-b border-cat-border bg-cat-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-baseline gap-3">
            <span className="text-base font-semibold tracking-tight text-cat-fg">Conflux</span>
            <span className="truncate text-sm text-cat-fg-muted">パーツ仕様一覧</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <a
              href={baseHref}
              className="inline-flex min-h-9 max-md:min-h-10 items-center rounded-md border border-cat-border px-3 py-1.5 text-sm font-medium text-cat-fg hover:bg-cat-surface-subtle transition-colors duration-150 ease-out"
            >
              エディタへ
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'ライトテーマへ切り替え' : 'ダークテーマへ切り替え'}
              className="inline-flex min-h-9 max-md:min-h-10 items-center gap-1.5 rounded-md border border-cat-border bg-cat-surface px-3 py-1.5 text-sm font-medium text-cat-fg hover:bg-cat-surface-subtle transition-colors duration-150 ease-out cursor-pointer"
            >
              {isDark ? (
                <Sun className="size-4" aria-hidden="true" />
              ) : (
                <Moon className="size-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{isDark ? 'ライト' : 'ダーク'}</span>
            </button>
          </div>
        </div>
      </header>

      <main id="catalog-main" className="catalog-main mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-cat-fg sm:text-3xl [text-wrap:balance]">
            クリエイティブスペース パーツ仕様一覧
          </h1>
          <p className="mt-2.5 max-w-[68ch] text-sm leading-relaxed text-cat-fg-muted [text-wrap:pretty]">
            段階 1 のドメイン定義（app/src/domain/）から生成した、キューブ{' '}
            {allParts.length} 種・コネクト定義 {connectTypes.length}{' '}
            種・パラメータ範囲と既定値の参照ページです。ゲーム実機との整合は Issue #40
            で調査中のため、確認状態は「資料ベース」または「未確認」として区別しています。
          </p>

          <a href={`${baseHref}research/`} className="mt-3 inline-block text-sm text-cat-accent underline">
            実機調査一覧
          </a>

          <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-y border-cat-border py-3 text-sm">
            <div className="flex items-baseline gap-2">
              <dt className="text-cat-fg-muted">パーツ種別</dt>
              <dd className="font-semibold tabular-nums text-cat-fg">{allParts.length} 種</dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-cat-fg-muted">実機確認済み</dt>
              <dd className="font-semibold tabular-nums text-cat-status-verified-fg">
                {statusCounts.verified} 種
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-cat-fg-muted">資料ベース</dt>
              <dd className="font-semibold tabular-nums text-cat-status-documented-fg">
                {statusCounts.documented} 種
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-cat-fg-muted">未確認</dt>
              <dd className="font-semibold tabular-nums text-cat-status-unverified-fg">
                {statusCounts.unverified} 種
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-cat-fg-muted">チャンネル範囲</dt>
              <dd className="font-mono text-xs font-medium tabular-nums text-cat-fg">
                {formatChannel(CHANNEL_RANGE.min)}〜{formatChannel(CHANNEL_RANGE.max)}
              </dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-cat-fg-muted">コネクト定義</dt>
              <dd className="font-semibold tabular-nums text-cat-fg">
                {connectTypes.length} 種
              </dd>
            </div>
          </dl>
        </div>

        <CompactCatalogContents groups={filteredGroups} totalConnectTypes={connectTypes.length} />

        <FilterBar
          filter={filter}
          allParts={allParts}
          connectTypes={connectTypes}
          statusCounts={statusCounts}
          onChange={setFilter}
          onReset={resetFilter}
        />

        <div
          role="status"
          aria-live="polite"
          className="mt-4 text-sm font-medium text-cat-fg-muted tabular-nums"
        >
          {filtering
            ? `表示中: ${filteredParts.length} / ${allParts.length} 種`
            : `全 ${allParts.length} 種を表示中（実機確認済み ${statusCounts.verified} / 資料ベース ${statusCounts.documented} / 未確認 ${statusCounts.unverified}）`}
        </div>

        <div className="mt-6 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-8">
          <CatalogSidebar
            groups={filteredGroups}
            totalConnectTypes={connectTypes.length}
          />

          <div className="min-w-0 space-y-10">
            {filteredGroups.length === 0 ? (
              <section
                aria-label="検索結果なし"
                className="rounded-lg border border-cat-border bg-cat-surface p-6"
              >
                <h2 className="text-base font-semibold text-cat-fg">
                  条件に一致するパーツはありません
                </h2>
                <p className="mt-1.5 max-w-[68ch] text-sm text-cat-fg-muted">
                  {filter.query.trim() !== ''
                    ? `検索語「${filter.query.trim()}」と現在の絞り込み条件に一致するパーツが見つかりませんでした。`
                    : '選択中の分類・確認状態・送受信動作の組み合わせに該当するパーツがありません。'}
                </p>
                <button
                  type="button"
                  onClick={resetFilter}
                  className="mt-4 inline-flex min-h-9 max-md:min-h-10 items-center gap-1.5 rounded-md border border-cat-border-strong bg-cat-surface px-3 py-1.5 text-sm font-medium text-cat-fg hover:bg-cat-surface-subtle transition-colors duration-150 ease-out cursor-pointer"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>絞り込みを解除</span>
                </button>
              </section>
            ) : (
              filteredGroups.map((group) => (
                <section
                  key={group.category}
                  id={`category-${group.category}`}
                  aria-labelledby={`category-heading-${group.category}`}
                  className="scroll-mt-20 space-y-4"
                >
                  <div className="flex items-baseline justify-between border-b border-cat-border pb-2">
                    <h2
                      id={`category-heading-${group.category}`}
                      className="text-xl font-semibold text-cat-fg"
                    >
                      {group.label}
                    </h2>
                    <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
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
        </div>
      </main>

      <footer className="catalog-footer mt-14 border-t border-cat-border bg-cat-surface py-6">
        <div className="mx-auto max-w-7xl px-4 text-xs leading-relaxed text-cat-fg-muted sm:px-6 lg:px-8">
          <p>
            掲載データは app/src/domain/ の型・定数定義から自動生成しています。ゲーム実機での仕様確認状態は Issue #40 の調査結果を正本とし、確認完了後に順次更新します。
          </p>
        </div>
      </footer>
    </div>
  );
}
