import { Badge } from '@/components/ui/badge';
import type { ResearchSection } from './researchItems';

const STATUS_VARIANT = {
  未着手: 'secondary',
  調査中: 'info',
  検証待ち: 'warning',
  検証済み: 'success',
} as const satisfies Record<ResearchSection['state'], 'secondary' | 'info' | 'warning' | 'success'>;

export function ResearchStatusBadge({ state, id }: { state: ResearchSection['state']; id?: string }) {
  return <Badge id={id} variant={STATUS_VARIANT[state]}>{state}</Badge>;
}
