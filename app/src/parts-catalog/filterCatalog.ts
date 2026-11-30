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

function buildSearchFragments(part: PartSpecEntry): string[] {
  return [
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
}

function normalizeSearchText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (kana) =>
    String.fromCharCode(kana.charCodeAt(0) - 0x60),
  );
}

function foldKanaVariants(text: string): string {
  return text.replace(/[ーっ]/g, '');
}

function matchRank(fields: readonly string[], token: string): number {
  if (!token) return Infinity;
  if (fields.includes(token)) return 0;
  if (fields.some((field) => field.startsWith(token))) return 1;
  if (fields.some((field) => field.includes(token))) return 2;
  return Infinity;
}

function rankSearchMatch(fragments: string[], tokens: string[]): number {
  const literalFields = fragments.map((field) => field.toLowerCase());
  const normalizedFields = fragments.map(normalizeSearchText);
  const foldedFields = normalizedFields.map(foldKanaVariants);
  // すべての語を含む候補を、最も弱い一致の種類で並べる。
  return tokens.reduce((rank, token) => {
    const normalized = normalizeSearchText(token);
    return Math.max(rank, Math.min(
      matchRank(literalFields, token) * 3,
      matchRank(normalizedFields, normalized) * 3 + 1,
      matchRank(foldedFields, foldKanaVariants(normalized)) * 3 + 2,
    ));
  }, 0);
}

/** 検索語・分類・確認状態・送受信動作の組み合わせでパーツ一覧を絞り込む。 */
export function filterParts(
  parts: readonly PartSpecEntry[],
  filter: CatalogFilter,
  fuzzySearch = true,
): PartSpecEntry[] {
  const tokens = tokenizeQuery(filter.query);
  const candidates = parts.filter((part) => {
    if (filter.category !== 'all' && part.category !== filter.category) return false;
    if (filter.status !== 'all' && part.verificationStatus !== filter.status) return false;
    return filter.connectType === 'all' ||
      part.sendOptions.some((opt) => opt.id === filter.connectType) ||
      part.allReceiveOptions.some((opt) => opt.id === filter.connectType);
  });

  if (tokens.length === 0) return candidates;
  if (!fuzzySearch) {
    return candidates.filter((part) => {
      const corpus = buildSearchFragments(part).join('\n').toLowerCase();
      return tokens.every((token) => corpus.includes(token));
    });
  }

  return candidates
    .map((part) => ({ part, rank: rankSearchMatch(buildSearchFragments(part), tokens) }))
    .filter(({ rank }) => Number.isFinite(rank))
    .sort((a, b) => a.rank - b.rank)
    .map(({ part }) => part);
}
