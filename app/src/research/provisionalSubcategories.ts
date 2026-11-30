import assignments from '../../research/provisional-subcategories.json';

const assigned = new Map(assignments.filter(({ subcategories }) => subcategories.length)
  .map(({ partId, subcategories, basis }) => [partId, { subcategories, basis }]));

export function getProvisionalSubcategories(partId: string) {
  return assigned.get(partId);
}
