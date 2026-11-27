import type { CategoryGroup } from '../types';

interface CatalogSidebarProps {
  readonly groups: readonly CategoryGroup[];
  readonly totalConnectTypes: number;
}

export function CatalogSidebar({ groups, totalConnectTypes }: CatalogSidebarProps) {
  return (
    <aside className="hidden lg:block lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto overscroll-contain">
      <nav
        aria-label="パーツ分類の目次"
        className="rounded-lg border border-cat-border bg-cat-surface p-4"
      >
        <p className="mb-3 text-xs font-semibold text-cat-fg-muted">目次</p>

        {groups.length === 0 ? (
          <p className="text-xs text-cat-fg-muted">該当するパーツはありません。</p>
        ) : (
          <ul className="space-y-4">
            {groups.map((group) => (
              <li key={group.category}>
                <a
                  href={`#category-${group.category}`}
                  className="block py-0.5 text-xs font-semibold text-cat-fg hover:text-cat-accent transition-colors duration-150 ease-out"
                >
                  {group.label}
                </a>
                <ul className="mt-1 space-y-0.5 border-s border-cat-border ps-2.5">
                  {group.parts.map((part) => (
                    <li key={part.id}>
                      <a
                        href={`#part-${part.id}`}
                        className="block rounded py-1 text-xs leading-snug text-cat-fg-muted hover:text-cat-fg transition-colors duration-150 ease-out"
                      >
                        {part.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 border-t border-cat-border pt-3">
          <a
            href="#connect-types-appendix"
            className="flex items-center justify-between py-1 text-xs font-medium text-cat-fg hover:text-cat-accent transition-colors duration-150 ease-out"
          >
            <span>コネクト種別一覧</span>
            <span className="font-mono tabular-nums text-cat-fg-muted">
              {totalConnectTypes}
            </span>
          </a>
        </div>
      </nav>
    </aside>
  );
}
