import type { Part } from '@/domain';

export const PART_STATE_AXES = [
  { key: 'isVisible', label: '表示' },
  { key: 'isTouchable', label: '接触' },
  { key: 'isAccessible', label: 'アクセス' },
  { key: 'isConnectEnabled', label: '送受信' },
] satisfies readonly { key: keyof Part; label: string }[];

export function partStateOffLabels(state: Pick<Part, (typeof PART_STATE_AXES)[number]['key']>): string[] {
  return PART_STATE_AXES.filter(({ key }) => !state[key]).map(({ label }) => `${label}OFF`);
}
