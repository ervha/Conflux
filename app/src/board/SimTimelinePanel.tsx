// シミュレーション実行履歴のタイムラインと巻き戻しパネル（評価ドキュメント P03）。
// 巻き戻し位置より後のログは薄く表示し、どこまで戻っているかを一目で分かるようにする。
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatChannel } from '@/domain';
import { useBoardStore } from '@/stores/useBoardStore';
import { channelBadgeTextColor, channelColor } from './channelColors';

export function SimTimelinePanel({ onClose }: { readonly onClose: () => void }) {
  const entries = useBoardStore((s) => s.sim.history.entries);
  const currentIndex = useBoardStore((s) => s.sim.historyIndex);
  const isSimulationMode = useBoardStore((s) => s.sim.isSimulationMode);
  const seekHistory = useBoardStore((s) => s.seekHistory);
  const stepHistory = useBoardStore((s) => s.stepHistory);
  const resetSimulation = useBoardStore((s) => s.resetSimulation);

  const total = entries.length;
  const sliderValue = total > 0 ? Math.max(0, Math.min(total - 1, currentIndex)) : 0;

  return (
    <section
      aria-label="シミュレーションタイムライン"
      className="flex h-full flex-col bg-card text-card-foreground"
    >
      <div className="flex items-center justify-between gap-2 border-b bg-board-chrome/70 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">タイムライン</h2>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
            {total > 0 ? `ステップ ${currentIndex + 1} / ${total}` : '履歴なし'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="シミュレーション状態をリセット"
                disabled={!isSimulationMode}
                onClick={resetSimulation}
              >
                <RotateCcw />
              </Button>
            </TooltipTrigger>
            <TooltipContent>シミュレーション状態をリセット</TooltipContent>
          </Tooltip>
          <Button type="button" variant="ghost" size="icon-xs" aria-label="タイムラインを閉じる" onClick={onClose}>
            <X />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-b px-4 py-3">
        {total > 1 && (
          <Slider
            aria-label="履歴位置シーク"
            min={0}
            max={total - 1}
            step={1}
            value={[sliderValue]}
            onValueChange={(vals) => {
              const idx = vals[0];
              if (idx !== undefined) seekHistory(idx);
            }}
          />
        )}
        <div className="flex items-center justify-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="最初へ戻る"
                disabled={total === 0 || currentIndex <= 0}
                onClick={() => seekHistory(0)}
              >
                <ChevronsLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent>最初へ戻る</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="1ステップ戻る ([)"
                disabled={total === 0 || currentIndex <= 0}
                onClick={() => stepHistory(-1)}
              >
                <ChevronLeft />
              </Button>
            </TooltipTrigger>
            <TooltipContent>1ステップ戻る ([)</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="1ステップ進む (])"
                disabled={total === 0 || currentIndex >= total - 1}
                onClick={() => stepHistory(1)}
              >
                <ChevronRight />
              </Button>
            </TooltipTrigger>
            <TooltipContent>1ステップ進む (])</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="最新へ進む"
                disabled={total === 0 || currentIndex >= total - 1}
                onClick={() => seekHistory(total - 1)}
              >
                <ChevronsRight />
              </Button>
            </TooltipTrigger>
            <TooltipContent>最新へ進む</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {total === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            シミュレーションを開始すると、実行履歴がここへ記録されます。
          </p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {entries.map((entry, idx) => {
              const isCurrent = idx === currentIndex;
              const isAfterCursor = idx > currentIndex;
              const event = entry.event;
              const bg = event?.channelNumber != null ? channelColor(event.channelNumber) : undefined;
              const fg = bg ? channelBadgeTextColor(bg) : undefined;

              return (
                <li key={idx}>
                  <button
                    type="button"
                    aria-current={isCurrent ? 'step' : undefined}
                    data-future={isAfterCursor ? 'true' : 'false'}
                    onClick={() => seekHistory(idx)}
                    className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors duration-150 ${
                      isCurrent
                        ? 'border-board-info bg-board-info-subtle font-medium'
                        : 'border-border bg-background hover:bg-muted/60'
                    } ${isAfterCursor ? 'opacity-45' : ''}`}
                  >
                    <span className="w-6 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                      #{idx + 1}
                    </span>
                    {event ? (
                      <>
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums"
                          style={{ backgroundColor: bg, color: fg }}
                        >
                          {event.channelNumber === null ? `連動 ${event.teleportNum} 番` : `CH ${formatChannel(event.channelNumber)}`}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-foreground">{event.actionLabel}</span>
                      </>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">初期状態</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
