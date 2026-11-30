import type { ResearchKind, ResearchTarget } from './researchRecords';

export const PART_ID = /^R-[0-9]{4,}$/;
export const RESEARCH_KEY = /^R-[0-9]{4,}-(detail|connect|category)$/;

const suffixes = {
  詳細確認: 'detail',
  コネクト対応チェック: 'connect',
  カテゴリー確認: 'category',
} as const satisfies Record<ResearchKind, string>;

export const RESEARCH_KINDS = ['詳細確認', 'コネクト対応チェック', 'カテゴリー確認'] as const;

export function researchKey({ id, section }: ResearchTarget) {
  return `${id}-${suffixes[section]}`;
}
