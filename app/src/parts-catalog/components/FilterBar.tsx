import { cn } from 'cn';
import { RotateCcw, Search, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { CUBE_CATEGORIES, CUBE_CATEGORY_IDS, type ConnectTypeId } from '@/domain';
import { hasActiveFilter } from '../filterCatalog';
import type {
  CatalogFilter,
  ConnectTypeEntry,
  PartSpecEntry,
} from '../types';

interface FilterBarProps {
  readonly filter: CatalogFilter;
  readonly allParts: readonly PartSpecEntry[];
  readonly connectTypes: readonly ConnectTypeEntry[];
  readonly fuzzySearch: boolean;
  readonly onFuzzySearchChange: (checked: boolean) => void;
  readonly onChange: (next: CatalogFilter) => void;
  readonly onReset: () => void;
}

export function FilterBar({
  filter,
  allParts,
  connectTypes,
  fuzzySearch,
  onFuzzySearchChange,
  onChange,
  onReset,
}: FilterBarProps) {
  const sendConnects = connectTypes.filter((c) => c.direction === 'send' && c.offeredInEditor);
  const receiveConnects = connectTypes.filter(
    (c) => c.direction === 'receive' && c.offeredInEditor,
  );

  const categoryCounts = new Map(
    CUBE_CATEGORY_IDS.map((cat) => [
      cat,
      allParts.filter((part) => part.category === cat).length,
    ]),
  );

  const active = hasActiveFilter(filter);

  const chipClass = (selected: boolean) =>
    cn(
      'inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors duration-150 ease-out cursor-pointer',
      selected
        ? 'border-cat-accent bg-cat-accent-surface text-cat-accent-fg'
        : 'border-cat-border bg-cat-surface text-cat-fg hover:bg-cat-surface-subtle',
    );

  return (
    <section
      aria-label="検索と絞り込み"
    >
      <div className="grid gap-4">
        <div className="min-w-0">
          <label
            htmlFor="catalog-search"
            className="mb-1.5 block text-sm font-medium text-cat-fg"
          >
            キーワード検索
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-cat-fg-muted"
              aria-hidden="true"
            />
            <input
              id="catalog-search"
              type="search"
              value={filter.query}
              onChange={(event) => onChange({ ...filter, query: event.target.value })}
              placeholder="例: タイマー、ディレイ、送信、目標"
              className="min-h-10 w-full rounded-md border border-cat-border-strong bg-cat-surface py-2 ps-9 pe-9 text-base text-cat-fg placeholder:text-cat-fg-muted sm:text-sm"
            />
            {filter.query !== '' && (
              <button
                type="button"
                aria-label="検索語をクリア"
                onClick={() => onChange({ ...filter, query: '' })}
                className="absolute end-1.5 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded text-cat-fg-muted hover:bg-cat-surface-subtle hover:text-cat-fg cursor-pointer"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div>
              <label htmlFor="catalog-fuzzy-search" className="block text-sm font-medium text-cat-fg">
                あいまい検索
              </label>
              <p id="catalog-fuzzy-search-description" className="mt-0.5 text-xs text-cat-fg-muted">
                ひらがな・カタカナや長音などの表記ゆれを含めて検索します
              </p>
            </div>
            <Switch
              id="catalog-fuzzy-search"
              aria-describedby="catalog-fuzzy-search-description"
              checked={fuzzySearch}
              onCheckedChange={onFuzzySearchChange}
              className="border-cat-border-strong bg-cat-surface-subtle focus-visible:border-cat-accent focus-visible:ring-cat-accent/50 data-[state=checked]:border-cat-accent data-[state=checked]:bg-cat-accent [&_[data-slot=switch-thumb]]:bg-cat-fg data-[state=checked]:[&_[data-slot=switch-thumb]]:bg-cat-surface"
            />
          </div>
        </div>

        <div className="min-w-0">
          <label
            htmlFor="catalog-connect-select"
            className="mb-1.5 block text-sm font-medium text-cat-fg"
          >
            送信条件・受信動作で絞り込み
          </label>
          <select
            id="catalog-connect-select"
            value={filter.connectType}
            onChange={(event) =>
              onChange({
                ...filter,
                connectType: event.target.value as ConnectTypeId | 'all',
              })
            }
            className="min-h-10 w-full rounded-md border border-cat-border-strong bg-cat-surface px-3 py-2 text-base text-cat-fg sm:text-sm"
          >
            <option value="all">すべて</option>
            <optgroup label="送信条件">
              {sendConnects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="受信後の動作">
              {receiveConnects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <div>
          <span
            id="filter-category-label"
            className="mb-2 block text-xs font-semibold text-cat-fg-muted"
          >
            分類
          </span>
          <div
            role="group"
            aria-labelledby="filter-category-label"
            className="flex flex-wrap gap-2"
          >
            <button
              type="button"
              aria-pressed={filter.category === 'all'}
              onClick={() => onChange({ ...filter, category: 'all' })}
              className={chipClass(filter.category === 'all')}
            >
              <span>すべて</span>
              <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
                {allParts.length}
              </span>
            </button>
            {CUBE_CATEGORY_IDS.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={filter.category === category}
                onClick={() => onChange({ ...filter, category })}
                className={chipClass(filter.category === category)}
              >
                <span>{CUBE_CATEGORIES[category].label}</span>
                <span className="font-mono text-xs tabular-nums text-cat-fg-muted">
                  {categoryCounts.get(category) ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>

        {active && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-cat-border-strong bg-cat-surface px-3 py-1.5 text-sm font-medium text-cat-fg hover:bg-cat-surface-subtle transition-colors duration-150 ease-out cursor-pointer"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>絞り込みを解除</span>
          </button>
        )}
      </div>
    </section>
  );
}
