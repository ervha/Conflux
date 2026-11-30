import { SidebarSection } from '@/shell/SidebarSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Toggle } from '@/components/ui/toggle';
import { RotateCcw, Search, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { CUBE_CATEGORIES, CUBE_CATEGORY_IDS } from '@/domain';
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

  return (
    <SidebarSection
      aria-label="検索と絞り込み"
    >
      <div className="grid gap-4">
        <div className="min-w-0">
          <label
            htmlFor="catalog-search"
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            キーワード検索
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="catalog-search"
              type="search"
              value={filter.query}
              onChange={(event) => onChange({ ...filter, query: event.target.value })}
              placeholder="例: タイマー、ディレイ、送信、目標"
              className="min-h-10 ps-9 pe-9 text-base sm:text-sm"
            />
            {filter.query !== '' && (
              <Button
                type="button"
                aria-label="検索語をクリア"
                onClick={() => onChange({ ...filter, query: '' })}
                variant="ghost"
                size="icon-xs"
                className="absolute end-1.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div>
              <label htmlFor="catalog-fuzzy-search" className="block text-sm font-medium text-foreground">
                あいまい検索
              </label>
              <p id="catalog-fuzzy-search-description" className="mt-0.5 text-xs text-muted-foreground">
                ひらがな・カタカナや長音などの表記ゆれを含めて検索します
              </p>
            </div>
            <Switch
              id="catalog-fuzzy-search"
              aria-describedby="catalog-fuzzy-search-description"
              checked={fuzzySearch}
              onCheckedChange={onFuzzySearchChange}
            />
          </div>
        </div>

        <div className="min-w-0">
          <label
            htmlFor="catalog-connect-select"
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            送信条件・受信動作で絞り込み
          </label>
          <NativeSelect
            id="catalog-connect-select"
            value={filter.connectType}
            onChange={(event) =>
              onChange({
                ...filter,
                connectType: connectTypes.find(({ id }) => id === event.target.value)?.id ?? 'all',
              })
            }
            className="min-h-10 text-base sm:text-sm"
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
          </NativeSelect>
        </div>
      </div>

      <div className="mt-5 space-y-4">
        <div>
          <span
            id="filter-category-label"
            className="mb-2 block text-xs font-semibold text-muted-foreground"
          >
            分類
          </span>
          <div
            role="group"
            aria-labelledby="filter-category-label"
            className="flex flex-wrap gap-2"
          >
            <Toggle
              type="button"
              variant="outline"
              pressed={filter.category === 'all'}
              onClick={() => onChange({ ...filter, category: 'all' })}
              className="min-h-10"
            >
              <span>すべて</span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {allParts.length}
              </span>
            </Toggle>
            {CUBE_CATEGORY_IDS.map((category) => (
              <Toggle
                key={category}
                type="button"
                variant="outline"
                pressed={filter.category === category}
                onClick={() => onChange({ ...filter, category })}
                className="min-h-10"
              >
                <span>{CUBE_CATEGORIES[category].label}</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {categoryCounts.get(category) ?? 0}
                </span>
              </Toggle>
            ))}
          </div>
        </div>

        {active && (
          <Button
            type="button"
            onClick={onReset}
            variant="outline"
            className="min-h-10"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>絞り込みを解除</span>
          </Button>
        )}
      </div>
    </SidebarSection>
  );
}
