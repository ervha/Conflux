import { isSendType, type Part } from '@/domain';

export function boardOverview(parts: Iterable<Part>) {
  let partCount = 0;
  const channels = new Map<number, { send: boolean; receive: boolean }>();
  for (const part of parts) {
    partCount++;
    for (const row of Object.values(part.connects)) {
      const directions = channels.get(row.channel) ?? { send: false, receive: false };
      if (isSendType(row.type)) directions.send = true;
      else directions.receive = true;
      channels.set(row.channel, directions);
    }
  }
  const connectedCount = [...channels.values()].filter(({ send, receive }) => send && receive).length;
  return {
    partCount,
    connectedCount,
    unconnectedCount: channels.size - connectedCount,
    channels: [...channels.keys()].sort((a, b) => a - b),
  };
}
