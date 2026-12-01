import { Search } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CUBE_TYPES, type Part } from '@/domain';

interface BoardPartSearchProps {
  readonly parts: readonly Part[];
  readonly onSelectPart: (partId: Part['id']) => void;
}

export function BoardPartSearch({ parts, onSelectPart }: BoardPartSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const term = query.trim().toLowerCase();
  const matches = term ? parts.filter((part) => part.name.toLowerCase().includes(term)) : [];

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setQuery('');
  };

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      <Popover.Trigger asChild>
        <Button type="button" size="sm" variant="outline" className="board-toolbar-icon max-md:has-[>svg]:px-0" title="パーツ検索">
          <Search />
          <span className="max-md:sr-only">パーツ検索</span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label="パーツ検索"
          align="start"
          sideOffset={6}
          className="z-50 w-80 max-w-[var(--radix-popover-content-available-width)] rounded-lg border bg-card p-2 text-card-foreground shadow-lg"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <Input
            ref={inputRef}
            type="search"
            aria-label="パーツ名"
            placeholder="パーツ名で検索"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {term && (
            matches.length === 0 ? (
              <p role="status" className="px-2 pt-2 text-sm text-muted-foreground">一致するパーツがありません</p>
            ) : (
              <ul aria-label="検索結果" className="mt-2 max-h-[min(16rem,40dvh)] overflow-y-auto">
                {matches.map((part) => (
                  <li key={part.id}>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-auto w-full flex-col items-start gap-0 whitespace-normal px-2 text-left"
                      onClick={() => {
                        onSelectPart(part.id);
                        handleOpenChange(false);
                      }}
                    >
                      <span className="max-w-full wrap-anywhere">{part.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {CUBE_TYPES[part.cubeType].label} · ({part.x}, {part.y})
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
