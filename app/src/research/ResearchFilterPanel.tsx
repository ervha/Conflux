import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { RESEARCH_KINDS } from './researchIds';
import { RESEARCH_SOURCES, RESEARCH_STATES, type ResearchFilters } from './researchItems';

const CONTROL = 'min-h-11 w-full min-w-0 rounded-md border border-cat-border-strong bg-cat-surface px-2 text-sm focus-visible:outline-2 focus-visible:outline-cat-ring';

function ResearchFilter<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly T[];
  value: T | '';
  onChange: (value: T | '') => void;
}) {
  return (
    <label className="grid min-w-0 gap-1">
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

export function ResearchFilterPanel({ filters, onChange, onReset }: {
  filters: ResearchFilters;
  onChange: (filters: ResearchFilters) => void;
  onReset: () => void;
}) {
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <Card role="group" aria-label="調査項目の絞り込み"
      className="gap-2 rounded-md border-cat-border bg-cat-surface p-3 text-cat-fg shadow-none sm:p-4">
      <div className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
        <label className="col-span-2 grid gap-1 lg:col-span-1">
          キーワード
          <Input type="search" placeholder="パーツ名・ID など" className={`${CONTROL} text-cat-fg placeholder:text-cat-fg-muted`}
            value={filters.query} onChange={(event) => onChange({ ...filters, query: event.target.value })} />
        </label>
        <ResearchFilter label="確認の種類" options={RESEARCH_KINDS} value={filters.kind}
          onChange={(kind) => onChange({ ...filters, kind })} />
        <ResearchFilter label="状態" options={RESEARCH_STATES} value={filters.state}
          onChange={(state) => onChange({ ...filters, state })} />
        <ResearchFilter label="入手元カテゴリ" options={RESEARCH_SOURCES} value={filters.source}
          onChange={(source) => onChange({ ...filters, source })} />
        <Button type="button" variant="ghost" className="min-h-11 self-end text-cat-accent hover:bg-cat-accent-surface hover:text-cat-accent-fg lg:col-start-4 lg:justify-self-end"
          aria-disabled={!hasFilters}
          onClick={() => { if (hasFilters) onReset(); }}>
          絞り込みを解除
        </Button>
      </div>
    </Card>
  );
}
