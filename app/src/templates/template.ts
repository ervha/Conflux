import { allocateRelativeChannels, type ChannelMemos } from '@/analysis/channels';
import { sortConnectRows, type Part } from '@/domain';
import { sortParts } from '@/engine';
import type { Point } from '@/layout';
import { nearestTemplateOffset } from './placement';
import { MAX_TEMPLATE_PARTS, templateChannels, templateSchema, type PartTemplate } from './schema';

/** 選択パーツのコネクト行を元の並び順で保存し、チャンネル番号を相対化する。 */
export function extractTemplate(
  parts: readonly Part[],
  selectedIds: ReadonlySet<string>,
  memos: ChannelMemos,
): PartTemplate {
  const selected = parts.filter((part) => selectedIds.has(part.id));
  if (selected.length === 0 || selected.length > MAX_TEMPLATE_PARTS) {
    return templateSchema.parse({ parts: selected, memos: {} });
  }
  const channels = templateChannels(selected).sort((a, b) => a - b);
  const relative = new Map(channels.map((channel, index) => [channel, index + 1]));
  const left = Math.min(...selected.map(({ x }) => x));
  const top = Math.min(...selected.map(({ y }) => y));

  return templateSchema.parse({
    parts: sortParts(selected).map((part) => ({
      ...part,
      x: part.x - left,
      y: part.y - top,
      connects: Object.fromEntries(sortConnectRows(part.connects).map(({ type, label, channel, order }, index) => [
        String(index).padStart(6, '0'),
        { type, label, channel: relative.get(channel)!, order },
      ])),
    })),
    memos: Object.fromEntries(channels.flatMap((channel, index) => {
      const memo = memos.get(channel);
      return memo ? [[index + 1, memo]] : [];
    })),
  });
}

export function planTemplateApplication(
  input: PartTemplate,
  existing: readonly Part[],
  currentMemos: ChannelMemos,
  origin: Point,
) {
  const template = templateSchema.parse(input);
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
    throw new RangeError('テンプレートの配置先は有限の座標で指定してください。');
  }
  const channels = allocateRelativeChannels(existing, templateChannels(template.parts));
  const channelFor = (relative: number) => {
    const channel = channels.get(relative);
    if (channel === undefined) throw new Error('テンプレートの相対チャンネルを割り当てられません。');
    return channel;
  };
  const offset = nearestTemplateOffset(template.parts, existing, origin);
  const parts = template.parts.map((part) => ({
    ...part,
    x: part.x + origin.x + offset.x,
    y: part.y + origin.y + offset.y,
    connects: Object.fromEntries(Object.entries(part.connects).map(([id, row]) =>
      [id, { ...row, channel: channelFor(row.channel) }],
    )),
  }));
  const memos = new Map<number, string>();
  for (const [relative, text] of Object.entries(template.memos)) {
    const channel = channelFor(Number(relative));
    if (!currentMemos.get(channel)) memos.set(channel, text);
  }
  return { parts, memos, offset, channels };
}
