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
    <nav
      aria-label="パーツ分類の目次"
      className="border-t border-border pt-4"
    >
      <p className="mb-3 text-xs font-semibold text-muted-foreground">目次</p>

      {groups.length === 0 ? (
        <p className="text-xs text-muted-foreground">該当するパーツはありません。</p>
      ) : (
        <ul className="space-y-4">
          {groups.map((group) => (
            <li key={group.category}>
              <a
                href={categoryHref(group, rankedResults)}
                className="block py-0.5 text-xs font-semibold text-foreground hover:text-ring transition-colors duration-150 ease-out"
              >
                {group.label}
              </a>
              <ul className="mt-1 space-y-0.5 border-s border-border ps-2.5">
                {group.parts.map((part) => (
                  <li key={part.id}>
                    <a
                      href={`#part-${part.id}`}
                      className="block rounded py-1 text-xs leading-snug text-muted-foreground hover:text-foreground transition-colors duration-150 ease-out"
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
  );
}


function ConnectTypesLink({ count }: { readonly count: number }) {
  return (
    <div className="mt-4 border-t border-border pt-3">
      <a
        href="#connect-types-appendix"
        className="flex items-center justify-between py-1 text-xs font-medium text-foreground hover:text-ring transition-colors duration-150 ease-out max-lg:min-h-10"
      >
        <span>コネクト種別一覧</span>
        <span className="font-mono tabular-nums text-muted-foreground">{count}</span>
      </a>
    </div>
  );
}
