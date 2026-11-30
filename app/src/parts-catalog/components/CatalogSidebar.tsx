import type { CategoryGroup } from '../types';

interface CatalogSidebarProps {
  readonly groups: readonly CategoryGroup[];
  readonly rankedResults: boolean;
  readonly totalConnectTypes: number;
}

function categoryHref(group: CategoryGroup, rankedResults: boolean): string {
  const first = group.parts[0];
  return rankedResults && first ? `#part-${first.id}` : `#category-${group.category}`;
}

export function CatalogSidebar({ groups, rankedResults, totalConnectTypes }: CatalogSidebarProps) {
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
                  href={categoryHref(group, rankedResults)}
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

        <ConnectTypesLink count={totalConnectTypes} />
      </nav>
    </aside>
  );
}


function ConnectTypesLink({ count }: { readonly count: number }) {
  return (
    <div className="mt-4 border-t border-cat-border pt-3">
      <a
        href="#connect-types-appendix"
        className="flex items-center justify-between py-1 text-xs font-medium text-cat-fg hover:text-cat-accent transition-colors duration-150 ease-out max-lg:min-h-10"
      >
        <span>コネクト種別一覧</span>
        <span className="font-mono tabular-nums text-cat-fg-muted">{count}</span>
      </a>
    </div>
  );
}

export function CompactCatalogContents({ groups, rankedResults, totalConnectTypes }: CatalogSidebarProps) {
  return (
    <nav aria-label="ページの目次" className="mb-4 rounded-lg border border-cat-border bg-cat-surface p-4 lg:hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-sm font-semibold">目次</h2>
        <a href="#catalog-search" className="inline-flex min-h-10 items-center text-sm text-cat-accent underline">
          絞り込みへ
        </a>
      </div>
      {groups.map((group) => (
        <details key={group.category} className="border-t border-cat-border">
          <summary className="cursor-pointer py-3 text-sm font-medium">{group.label}</summary>
          <ul className="mb-2 border-s border-cat-border ps-3">
            <li>
              <a href={categoryHref(group, rankedResults)} className="flex min-h-10 items-center text-sm text-cat-accent">
                分類の先頭へ
              </a>
            </li>
            {group.parts.map((part) => (
              <li key={part.id}>
                <a href={`#part-${part.id}`} className="flex min-h-10 items-center text-sm text-cat-fg-muted">
                  {part.label}
                </a>
              </li>
            ))}
          </ul>
        </details>
      ))}
      <ConnectTypesLink count={totalConnectTypes} />
    </nav>
  );
}
