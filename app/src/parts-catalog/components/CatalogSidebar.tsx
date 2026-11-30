import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { SidebarSection } from '@/shell/SidebarSection';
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
    <SidebarSection heading="目次">
      {groups.length === 0 && <p className="text-xs text-muted-foreground">該当するパーツはありません。</p>}
      <ReferenceSidebarNav label="パーツ分類の目次" trackSections links={[
        ...groups.map((group) => ({
          href: categoryHref(group, rankedResults),
          label: group.label,
          children: group.parts.map((part) => ({ href: `#part-${part.id}`, label: part.label })),
        })),
        {
          href: '#connect-types-appendix',
          label: 'コネクト種別一覧',
          detail: <span className="font-mono tabular-nums text-muted-foreground">{totalConnectTypes}</span>,
        },
      ]} />
    </SidebarSection>
  );
}
