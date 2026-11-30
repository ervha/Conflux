import { createContext } from 'react';
import type { WireFlowEdge } from './types';

interface BoardEmphasis {
  readonly partIds: ReadonlySet<string>;
  readonly wireIds: ReadonlySet<string>;
}

export const BoardEmphasisContext = createContext<BoardEmphasis | null>(null);

export function partSelectionEmphasis(
  selectedPartIds: readonly string[],
  edges: readonly Pick<WireFlowEdge, 'id' | 'source' | 'target'>[],
): BoardEmphasis | null {
  if (selectedPartIds.length === 0) return null;

  const selectedIds = new Set(selectedPartIds);

  const partIds = new Set(selectedIds);
  const wireIds = new Set<string>();
  for (const edge of edges) {
    if (selectedIds.has(edge.source) || selectedIds.has(edge.target)) {
      wireIds.add(edge.id);
      partIds.add(edge.source);
      partIds.add(edge.target);
    }
  }
  return { partIds, wireIds };
}
