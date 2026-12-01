import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { formatChannel } from '@/domain';
import { SidebarSection } from '@/shell/SidebarSection';
import { selectBoardContent, useSpaceStore } from '@/stores/useSpaceStore';
import { boardOverview } from './boardOverview';
import { channelBadgeBackgroundColor, channelBadgeTextColor, channelColor } from './channelColors';

export function BoardOverviewSection() {
  const { parts } = useSpaceStore(selectBoardContent);
  const overview = useMemo(() => boardOverview(parts.values()), [parts]);

  return (
    <SidebarSection heading="盤面の概要">
      <dl className="space-y-1 text-xs">
        <div className="flex justify-between gap-2"><dt>パーツ数</dt><dd>{overview.partCount}</dd></div>
        <div className="flex justify-between gap-2"><dt>配線数</dt><dd>{overview.connectedCount}</dd></div>
        <div className="flex justify-between gap-2"><dt>未接続チャンネル数</dt><dd>{overview.unconnectedCount}</dd></div>
      </dl>
      {overview.channels.length > 0 && (
        <div aria-label="チャンネルの色凡例" className="flex max-h-32 flex-wrap gap-1 overflow-y-auto overscroll-contain">
          {overview.channels.map((channel) => {
            const backgroundColor = channelBadgeBackgroundColor(channelColor(channel));
            return <Badge key={channel} style={{ backgroundColor, color: channelBadgeTextColor(backgroundColor) }}>CH {formatChannel(channel)}</Badge>;
          })}
        </div>
      )}
    </SidebarSection>
  );
}
