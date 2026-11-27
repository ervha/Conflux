import type { CatalogFilter, PartSpecEntry } from './types';

export const DEFAULT_CATALOG_FILTER: CatalogFilter = {
  query: '',
  category: 'all',
  status: 'all',
  connectType: 'all',
};

export function hasActiveFilter(filter: CatalogFilter): boolean {
  return (
    filter.query.trim() !== '' ||
    filter.category !== 'all' ||
    filter.status !== 'all' ||
    filter.connectType !== 'all'
  );
}

function tokenizeQuery(rawQuery: string): string[] {
  const normalized = rawQuery.replace(/\u3000/g, ' ').trim().toLowerCase();
  if (normalized === '') return [];
  return normalized.split(/\s+/).filter((token) => token.length > 0);
}

function buildSearchCorpus(part: PartSpecEntry): string {
  const fragments: string[] = [
    part.id,
    part.label,
    part.category,
    part.categoryLabel,
    part.role,
    ...part.usageNotes,
    ...part.sendOptions.flatMap((opt) => [opt.id, opt.label, opt.shortLabel, opt.menuLabel ?? '']),
    ...part.allReceiveOptions.flatMap((opt) => [opt.id, opt.label, opt.shortLabel, opt.menuLabel ?? '']),
    ...part.parameters.flatMap((param) =>
      param.kind === 'number'
        ? [param.key, param.label, param.unit]
        : [param.key, param.label, ...param.options.flatMap((o) => [o.id, o.label])],
    ),
    part.verification.send.note,
    part.verification.receive.note,
    part.verification.params.note,
    part.verification.behavior.note,
  ];
  return fragments.join('\n').toLowerCase();
}

/** 検索語・分類・確認状態・送受信動作の組み合わせでパーツ一覧を絞り込む。 */
export function filterParts(parts: readonly PartSpecEntry[], filter: CatalogFilter): PartSpecEntry[] {
  const tokens = tokenizeQuery(filter.query);

  return parts.filter((part) => {
    if (filter.category !== 'all' && part.category !== filter.category) return false;
    if (filter.status !== 'all' && part.verificationStatus !== filter.status) return false;
    if (filter.connectType !== 'all') {
      const hasConnect =
        part.sendOptions.some((opt) => opt.id === filter.connectType) ||
        part.allReceiveOptions.some((opt) => opt.id === filter.connectType);
      if (!hasConnect) return false;
    }
    if (tokens.length > 0) {
      const corpus = buildSearchCorpus(part);
      for (const token of tokens) {
        if (!corpus.includes(token)) return false;
      }
    }
    return true;
  });
}
