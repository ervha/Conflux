import { channelMatrix, channelStatus } from '@/analysis/channels';
import type { Part } from '@/domain';

export function boardOverview(parts: Iterable<Part>) {
  const list = [...parts];
  const channels = channelMatrix(list);
  const connectedCount = channels.filter((channel) => channelStatus(channel) === 'connected').length;
  return {
    partCount: list.length,
    connectedCount,
    unconnectedCount: channels.length - connectedCount,
    channels: channels.map((channel) => channel.channel),
  };
}
