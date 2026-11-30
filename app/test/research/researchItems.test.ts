import { expect, it } from 'vitest';
import { buildResearchItems, filterResearchItems, type ResearchFilters } from '@/research/researchItems';

const items = buildResearchItems([
  { id: 'R-0001', name: 'ガラスパネル A', src: ['SG'], detailConfirmed: false },
  { id: 'R-0002', name: 'がらすぱねる B', src: ['GP'], detailConfirmed: false },
]);

const filters: ResearchFilters = { kind: '', state: '', source: '', query: '' };

it.each(['がらすぱねる', 'ガラスパネル', 'ｶﾞﾗｽﾊﾟﾈﾙ', 'からすはねる'])(
  '表記ゆれのある検索語「%s」に一致する結果を ID 順で返す',
  (query) => {
    expect(filterResearchItems(items, { ...filters, query }).map(({ id }) => id))
      .toEqual(['R-0001', 'R-0002']);
  },
);

it('表記ゆれのある複数語と絞り込み条件を組み合わせる', () => {
  const filtered: ResearchFilters = {
    kind: '詳細確認', state: '未着手', source: 'SG', query: 'からすはねる　Ａ',
  };
  expect(filterResearchItems(items, filtered).map(({ id }) => id)).toEqual(['R-0001']);
  expect(filterResearchItems(items, { ...filtered, query: 'からすはねる B' })).toEqual([]);
  expect(filterResearchItems(items, { ...filtered, query: 'からすはねる っ' })).toEqual([]);
});
