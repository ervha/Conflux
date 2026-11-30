import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useId } from 'react';
import { RESEARCH_KINDS } from './researchIds';
import type { ResearchItem } from './researchItems';
import { ResearchStatusBadge } from './ResearchStatusBadge';

const COLUMNS = ['ID', 'パーツ名', '入手元', ...RESEARCH_KINDS];
const CELL = 'border-b border-border px-3 py-2.5 align-top';
const ROW_CELL = 'min-w-0 lg:border-b lg:border-border lg:px-3 lg:py-3 lg:align-top';

type OpenResearchItem = (id: string, triggerId: string) => void;

function ResearchRow({ item, onOpen, triggerId }: {
  item: ResearchItem;
  onOpen: OpenResearchItem;
  triggerId: string;
}) {
  return (
    <tr role="row" className="grid cursor-pointer grid-cols-3 items-start gap-2 border-b border-border p-3 last:border-b-0
      odd:bg-card even:bg-surface-subtle hover:bg-accent focus-within:bg-accent
      transition-colors motion-reduce:transition-none lg:table-row lg:p-0" onClick={() => onOpen(item.id, triggerId)}>
      <th role="rowheader" scope="row" className={`${ROW_CELL} col-span-3 whitespace-nowrap text-start font-normal`}>
        <Badge variant="outline" className="border-border-strong font-mono text-muted-foreground">{item.id}</Badge>
      </th>
      <td role="cell" className={`${ROW_CELL} col-span-3 lg:w-[28%]`}>
        <Button variant="ghost" id={triggerId} type="button" aria-haspopup="dialog"
          className="h-auto min-h-10 w-full justify-start p-0 text-start font-semibold wrap-anywhere whitespace-normal text-ring hover:bg-transparent hover:text-ring hover:underline lg:min-h-0">
          {item.name}
        </Button>
      </td>
      <td role="cell" className={`${ROW_CELL} col-span-3 lg:w-[17%]`}>
        <ul aria-label="入手元" className="flex flex-wrap gap-1">
          {item.sources.map((tag) => (
            <li key={tag}><Badge variant="outline" className="border-border text-muted-foreground">{tag}</Badge></li>
          ))}
        </ul>
      </td>
      {item.sections.map(({ kind, state, assignee }) => (
        <td role="cell" key={kind} className={`${ROW_CELL} space-y-1 border-t border-border pt-2 lg:border-t-0`}>
          <div aria-hidden="true" className="flex min-h-8 items-end text-xs leading-tight text-balance text-muted-foreground lg:hidden">{kind}</div>
          <ResearchStatusBadge state={state} />
          {assignee && <div className="wrap-anywhere text-xs text-muted-foreground">{assignee}</div>}
        </td>
      ))}
    </tr>
  );
}

export function ResearchTable({ items, label, onOpen }: {
  items: readonly ResearchItem[];
  label: string;
  onOpen: OpenResearchItem;
}) {
  const tableId = useId();

  return (
    <div role="region" aria-label={label}
      className="overflow-hidden rounded-md border border-border bg-card">
      <table role="table" className="block w-full text-start text-sm lg:table">
        <thead role="rowgroup" className="sr-only bg-surface-subtle lg:not-sr-only">
          <tr role="row">
            {COLUMNS.map((column) => (
              <th role="columnheader" key={column} scope="col" className={`${CELL} whitespace-nowrap text-start`}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block lg:table-row-group">
          {items.map((item) => (
            <ResearchRow key={item.id} item={item} onOpen={onOpen} triggerId={`${tableId}-${item.id}`} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
