// 盤面の上部操作バー（P06）。シミュレーション操作・チャンネルフォーカス・整列・Undo/Redo・補助パネル切替をまとめる。
import { useReactFlow } from '@xyflow/react';
import {
  LayoutGrid,
  List,
  Maximize,
  Lock,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  SkipForward,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useMemo, type Ref } from 'react';
import { DropdownMenu } from 'radix-ui';
import { channelMatrix } from '@/analysis';
import {
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { orderedParts } from '@/data';
import { formatChannel } from '@/domain';
import { arrangeNodes } from '@/layout';
import { useBoardStore } from '@/stores/useBoardStore';
import { selectBoardContent, useSpaceStore } from '@/stores/useSpaceStore';
import { MobileBoardPanelControls } from './BoardPanelRail';
import { BoardPartSearch } from './BoardPartSearch';
import { channelColor } from './channelColors';
import { SIM_SPEEDS } from './types';

export interface SimControlBarProps {
  readonly compact: boolean;
  readonly hasTemplates?: boolean;
  readonly listOpen: boolean;
  readonly onListOpenChange: (open: boolean) => void;
  readonly onAddPart?: () => void;
  readonly fullscreenButtonRef?: Ref<HTMLButtonElement>;
  readonly onEnterFullscreen?: () => void;
  readonly onSelectPart: (partId: string) => void;
}

const ALL_CHANNELS_VALUE = '__all__';

export function SimControlBar({ compact, hasTemplates = false, listOpen, onListOpenChange, onAddPart, onSelectPart, fullscreenButtonRef, onEnterFullscreen }: SimControlBarProps) {
  const { fitView } = useReactFlow();
  const content = useSpaceStore(selectBoardContent);
  const spaceId = useSpaceStore((s) => s.spaceId);
  const canEdit = useSpaceStore((s) => s.canEdit);
  const canUndo = useSpaceStore((s) => s.canUndo);
  const canRedo = useSpaceStore((s) => s.canRedo);
  const dispatch = useSpaceStore((s) => s.dispatch);
  const undo = useSpaceStore((s) => s.undo);
  const redo = useSpaceStore((s) => s.redo);

  const isSimulationMode = useBoardStore((s) => s.sim.isSimulationMode);
  const isPaused = useBoardStore((s) => s.sim.isPaused);
  const speed = useBoardStore((s) => s.speed);
  const focusedChannel = useBoardStore((s) => s.focusedChannel);
  const toggleSimulation = useBoardStore((s) => s.toggleSimulation);
  const togglePause = useBoardStore((s) => s.togglePause);
  const resetSimulation = useBoardStore((s) => s.resetSimulation);
  const step = useBoardStore((s) => s.step);
  const setSpeed = useBoardStore((s) => s.setSpeed);
  const setFocus = useBoardStore((s) => s.setFocus);

  const channelValue = focusedChannel === null ? ALL_CHANNELS_VALUE : String(focusedChannel);
  const changeChannel = (value: string) => setFocus(value === ALL_CHANNELS_VALUE ? null : Number(value));

  const parts = useMemo(() => orderedParts(content), [content]);

  const channelOptions = useMemo(() => {
    const memos = new Map<number, string>();
    for (const [key, text] of Object.entries(content.memos)) {
      const ch = Number(key);
      if (Number.isInteger(ch) && text.trim() !== '') memos.set(ch, text.trim());
    }
    return channelMatrix(parts, memos);
  }, [parts, content.memos]);

  const handleAutoLayout = () => {
    if (!canEdit || parts.length === 0) return;
    const positions = arrangeNodes(parts);
    dispatch({ type: 'autoLayout', positions });
    requestAnimationFrame(() => {
      void fitView({ padding: 0.12, maxZoom: 1.2, duration: 200 });
    });
  };

  const runningControls = isSimulationMode && (
    <>
      <Button type="button" size="sm" variant="secondary" onClick={togglePause}>
        {isPaused ? <Play /> : <Pause />}
        {isPaused ? '再開' : '一時停止'}
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" size="sm" variant="outline" onClick={step}>
            <SkipForward />
            1ステップ
          </Button>
        </TooltipTrigger>
        <TooltipContent>待機中の遅延の残り時間ぶん、なければ 100ms 進める</TooltipContent>
      </Tooltip>
      <Select value={String(speed)} onValueChange={(v) => setSpeed(SIM_SPEEDS.find((option) => String(option) === v) ?? speed)}>
        <SelectTrigger size="default" aria-label="シミュレーション速度" className="w-[74px] font-mono tabular-nums">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SIM_SPEEDS.map((v) => (
            <SelectItem key={v} value={String(v)} className="font-mono tabular-nums">
              {v}x
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" size="sm" variant="outline" onClick={resetSimulation}>
            <RotateCcw />
            リセット
          </Button>
        </TooltipTrigger>
        <TooltipContent>全パーツのシミュレーション状態を初期化</TooltipContent>
      </Tooltip>
    </>
  );

  const readOnlyBadge = !canEdit && (
    <Badge variant="outline" className="h-8 shrink-0 gap-1 rounded-md bg-muted px-2.5 text-xs text-muted-foreground">
      <Lock className="size-3.5" aria-hidden="true" />
      閲覧専用
    </Badge>
  );

  return (
    <div
      role="toolbar"
      aria-label="盤面操作"
      className="board-toolbar flex shrink-0 items-center justify-between gap-0.5 overflow-x-auto border-b bg-board-chrome px-3 py-2 md:gap-2"
    >
      <div className="flex shrink-0 items-center gap-0.5 md:gap-1.5">
        <div role="group" aria-label="表示切替" className="flex rounded-md border bg-surface-subtle">
          <Button type="button" size="sm" className="board-toolbar-icon max-md:has-[>svg]:px-0" variant={listOpen ? 'ghost' : 'secondary'} aria-pressed={!listOpen} onClick={() => onListOpenChange(false)}>
            <LayoutGrid className="md:hidden" aria-hidden="true" />
            <span className="max-md:sr-only">盤面</span>
          </Button>
          <Button type="button" size="sm" className="board-toolbar-icon max-md:has-[>svg]:px-0" variant={listOpen ? 'secondary' : 'ghost'} aria-pressed={listOpen} onClick={() => onListOpenChange(true)}>
            <List className="md:hidden" aria-hidden="true" />
            <span className="max-md:sr-only">パーツ一覧</span>
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          variant={isSimulationMode ? 'destructive' : 'default'}
          className="board-toolbar-icon max-md:has-[>svg]:px-0"
          data-tour="start-simulation"
          title={isSimulationMode ? 'シミュレーション停止' : 'シミュレーション開始'}
          onClick={toggleSimulation}
        >
          {isSimulationMode ? <Square /> : <Play />}
          <span className="max-md:sr-only">{isSimulationMode ? 'シミュレーション停止' : 'シミュレーション開始'}</span>
        </Button>

        {!compact && runningControls}

        {!compact && (
          <>
            <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />

            <div className="flex items-center gap-1">
              <Select
                value={channelValue}
                onValueChange={changeChannel}
              >
                <SelectTrigger size="default" aria-label="チャンネルフォーカス" className="max-w-[210px] min-w-[144px]">
                  <SelectValue placeholder="全チャンネル表示" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_CHANNELS_VALUE}>全チャンネル表示</SelectItem>
                  {channelOptions.map((info) => (
                    <SelectItem key={info.channel} value={String(info.channel)}>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: channelColor(info.channel) }}
                        />
                        <span className="font-mono tabular-nums">CH {formatChannel(info.channel)}</span>
                        {info.memo ? <span className="truncate text-muted-foreground">: {info.memo}</span> : null}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {focusedChannel !== null && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="チャンネルフォーカスを解除"
                      onClick={() => setFocus(null)}
                    >
                      <X />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>フォーカスを解除 (Esc)</TooltipContent>
                </Tooltip>
              )}
            </div>

            <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />
          </>
        )}

        <div className="flex items-center gap-0.5 md:gap-1">
          {!listOpen && <BoardPartSearch key={spaceId} parts={parts} onSelectPart={onSelectPart} />}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="default"
                className="board-toolbar-icon max-md:has-[>svg]:px-0"
                data-tour="add-part"
                disabled={!canEdit}
                onClick={onAddPart}
              >
                <Plus />
                <span className="max-md:sr-only">パーツを追加</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {canEdit ? 'キューブ種別を選んで新規パーツを追加' : '閲覧専用のため操作できません'}
            </TooltipContent>
          </Tooltip>
          {!compact && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={!canEdit || parts.length === 0}
                    onClick={handleAutoLayout}
                  >
                    <LayoutGrid />
                    自動整列
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {canEdit ? 'シグナルフロー順に自動整列' : '閲覧専用のため操作できません'}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="元に戻す"
                    disabled={!canEdit || !canUndo}
                    onClick={() => undo()}
                  >
                    <Undo2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>元に戻す (Ctrl+Z)</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="やり直す"
                    disabled={!canEdit || !canRedo}
                    onClick={() => redo()}
                  >
                    <Redo2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>やり直す (Ctrl+Y)</TooltipContent>
              </Tooltip>
            </>
          )}
          {!compact && readOnlyBadge}
        </div>
      </div>

      {compact && (
        <MobileBoardPanelControls
          parts={parts}
          hasTemplates={hasTemplates}
          menuActions={(
            <>
              <DropdownMenuItem disabled={!canEdit || parts.length === 0} onSelect={handleAutoLayout}>
                <LayoutGrid />自動整列
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canEdit || !canUndo} onSelect={() => undo()}>
                <Undo2 />元に戻す
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canEdit || !canRedo} onSelect={() => redo()}>
                <Redo2 />やり直す
              </DropdownMenuItem>
            </>
          )}
          channelActions={(
            <DropdownMenu.RadioGroup
              aria-label="チャンネルフォーカス"
              value={channelValue}
              onValueChange={changeChannel}
            >
              <DropdownMenuLabel>チャンネルフォーカス</DropdownMenuLabel>
              <DropdownMenuRadioItem value={ALL_CHANNELS_VALUE}>全チャンネル表示</DropdownMenuRadioItem>
              {channelOptions.map(({ channel, memo }) => (
                <DropdownMenuRadioItem key={channel} value={String(channel)}>
                  <span className="shrink-0 font-mono">CH {formatChannel(channel)}</span>
                  {memo && <span className="max-w-32 truncate text-muted-foreground">{memo}</span>}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          )}
        />
      )}
      {compact && onEnterFullscreen && (
        <Button ref={fullscreenButtonRef} type="button" size="icon-sm" variant="ghost"
          aria-label="盤面を全画面にする" title="盤面を全画面にする" onClick={onEnterFullscreen}
        >
          <Maximize aria-hidden="true" />
        </Button>
      )}
      {compact && readOnlyBadge}
      {compact && runningControls && (
        <div className="flex shrink-0 items-center gap-1">{runningControls}</div>
      )}
    </div>
  );
}
