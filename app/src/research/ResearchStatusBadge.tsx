import { Badge } from '@/components/ui/badge';
import type { ResearchSection } from './researchItems';

const STATUS_COLORS = {
  未着手: 'border-cat-border bg-cat-surface-subtle text-cat-fg-muted',
  調査中: 'border-cat-status-documented-border bg-cat-status-documented-bg text-cat-status-documented-fg',
  検証待ち: 'border-cat-status-unverified-border bg-cat-status-unverified-bg text-cat-status-unverified-fg',
  検証済み: 'border-cat-status-verified-border bg-cat-status-verified-bg text-cat-status-verified-fg',
} satisfies Record<ResearchSection['state'], string>;

export function ResearchStatusBadge({ state, id }: { state: ResearchSection['state']; id?: string }) {
  return <Badge id={id} variant="outline" className={STATUS_COLORS[state]}>{state}</Badge>;
}
