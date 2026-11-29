import type { ResearchSection } from './researchItems';

type Contribution = {
  name: string;
  verified: number;
  researched: number;
  reviewed: number;
};

export function countContributions(items: readonly ResearchSection[]) {
  const byName = new Map<string, Contribution>();

  for (const item of items) {
    if (item.state !== '検証済み') continue;

    const assignee = item.assignee?.trim();
    const verifier = item.verifier?.trim();
    for (const name of new Set([assignee, verifier])) {
      if (!name) continue;
      const contribution = byName.get(name) ?? { name, verified: 0, researched: 0, reviewed: 0 };
      contribution.verified++;
      if (name === assignee) contribution.researched++;
      if (name === verifier) contribution.reviewed++;
      byName.set(name, contribution);
    }
  }

  return [...byName.values()].sort(
    (left, right) => right.verified - left.verified || left.name.localeCompare(right.name, 'ja'),
  );
}
