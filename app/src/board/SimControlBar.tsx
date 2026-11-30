// 盤面の上部操作バー（P06）。シミュレーション操作・チャンネルフォーカス・整列・Undo/Redo・補助パネル切替をまとめる。
import { useReactFlow } from '@xyflow/react';
import {
  ArrowLeftRight,
  Clock,
  History,
  LayoutGrid,
  ListChecks,
  Lock,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  SkipForward,
  Square,
  Stethoscope,
  Undo2,
  X,
} from 'lucide-react';
import { useMemo } from 'react';
import { channelMatrix } from '@/analysis';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { checkKey, orderedParts } from '@/data';
import { formatChannel, sortConnectRows } from '@/domain';
import { arrangeNodes } from '@/layout';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { BoardPartSearch } from './BoardPartSearch';
import { channelColor } from './channelColors';
import { SIM_SPEEDS, type SimSpeed } from './types';

export interface SimControlBarProps {
  readonly compact: boolean;
  readonly listOpen: boolean;
  readonly onListOpenChange: (open: boolean) => void;
  readonly onAddPart?: () => void;
  readonly onSelectPart: (partId: string) => void;
}

const ALL_CHANNELS_VALUE = '__all__';

export function SimControlBar({ compact, listOpen, onListOpenChange, onAddPart, onSelectPart }: SimControlBarProps) {
  const { fitView } = useReactFlow();
  const content = useSpaceStore((s) => s.content);
  const spaceId = useSpaceStore((s) => s.spaceId);
  const canEdit = useSpaceStore((s) => s.canEdit);
  const canUndo = useSpaceStore((s) => s.canUndo);
  const canRedo = useSpaceStore((s) => s.canRedo);
  const historyCount = useSpaceStore((s) => s.history.length);
  const dispatch = useSpaceStore((s) => s.dispatch);
  const undo = useSpaceStore((s) => s.undo);
  const redo = useSpaceStore((s) => s.redo);

  const sim = useBoardStore((s) => s.sim);
  const speed = useBoardStore((s) => s.speed);
  const focusedChannel = useBoardStore((s) => s.focusedChannel);
  const diagnostics = useBoardStore((s) => s.diagnostics);
  const activeDrawer = useBoardStore((s) => s.activeDrawer);
  const toggleSimulation = useBoardStore((s) => s.toggleSimulation);
  const togglePause = useBoardStore((s) => s.togglePause);
  const resetSimulation = useBoardStore((s) => s.resetSimulation);
  const step = useBoardStore((s) => s.step);
  const setSpeed = useBoardStore((s) => s.setSpeed);
  const setFocus = useBoardStore((s) => s.setFocus);
  const toggleDrawer = useBoardStore((s) => s.toggleDrawer);

  const checked = useChecklistStore((s) => s.checked);

  const parts = useMemo(() => orderedParts(content), [content]);

  const channelOptions = useMemo(() => {
    const memos = new Map<number, string>();
    for (const [key, text] of Object.entries(content.memos)) {
      const ch = Number(key);
      if (Number.isInteger(ch) && text.trim() !== '') memos.set(ch, text.trim());
    }
    return channelMatrix(parts, memos);
  }, [parts, content.memos]);

  const { totalChecks, doneChecks } = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const p of parts) {
      for (const row of sortConnectRows(p.connects)) {
        total += 1;
        if (checked[checkKey(p.id, row.id)] === true) done += 1;
      }
    }
    return { totalChecks: total, doneChecks: done };
  }, [parts, checked]);

  const secondaryActions = [
    {
      drawer: 'timeline',
      label: 'タイムライン',
      Icon: History,
      count: sim.history.entries.length > 1 ? sim.history.entries.length : 0,
    },
    { drawer: 'history', label: '編集履歴', Icon: Clock, count: historyCount },
    { drawer: 'channels', label: 'CH 一括変更', Icon: ArrowLeftRight, count: 0 },
  ] satisfies ReadonlyArray<{
    drawer: Parameters<typeof toggleDrawer>[0];
    label: string;
    Icon: typeof History;
    count: number;
  }>;

  const handleAutoLayout = () => {
    if (!canEdit || parts.length === 0) return;
    const positions = arrangeNodes(parts);
    dispatch({ type: 'autoLayout', positions });
    requestAnimationFrame(() => {
      void fitView({ padding: 0.12, maxZoom: 1.2, duration: 200 });
    });
  };

  return (
    <div
      role="toolbar"
      aria-label="盤面操作"
      className="board-toolbar flex flex-wrap items-center justify-between gap-2 border-b bg-board-chrome px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <div role="group" aria-label="表示切替" className="flex rounded-md border bg-surface-subtle">
          <Button type="button" size="sm" variant={listOpen ? 'ghost' : 'secondary'} aria-pressed={!listOpen} onClick={() => onListOpenChange(false)}>
            盤面
          </Button>
          <Button type="button" size="sm" variant={listOpen ? 'secondary' : 'ghost'} aria-pressed={listOpen} onClick={() => onListOpenChange(true)}>
            パーツ一覧
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          variant={sim.isSimulationMode ? 'destructive' : 'default'}
          onClick={toggleSimulation}
        >
          {sim.isSimulationMode ? <Square /> : <Play />}
          {sim.isSimulationMode ? 'シミュレーション停止' : 'シミュレーション開始'}
        </Button>

        {sim.isSimulationMode && (
          <>
            <Button type="button" size="sm" variant="secondary" onClick={togglePause}>
              {sim.isPaused ? <Play /> : <Pause />}
              {sim.isPaused ? '再開' : '一時停止'}
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" size="sm" variant="outline" onClick={step}>
                  <SkipForward />
                  1ステップ
                </Button>
              </TooltipTrigger>
              <TooltipContent>待機中のタイマー・遅延を 1 段階進める</TooltipContent>
            </Tooltip>
            <Select value={String(speed)} onValueChange={(v) => setSpeed(Number(v) as SimSpeed)}>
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
        )}

        <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />

        <div className="flex items-center gap-1">
          <Select
            value={focusedChannel === null ? ALL_CHANNELS_VALUE : String(focusedChannel)}
            onValueChange={(v) => setFocus(v === ALL_CHANNELS_VALUE ? null : Number(v))}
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

        <div className="flex flex-wrap items-center gap-1">
          {!listOpen && <BoardPartSearch key={spaceId} parts={parts} onSelectPart={onSelectPart} />}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={!canEdit}
                onClick={onAddPart}
              >
                <Plus />
                パーツを追加
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {canEdit ? 'キューブ種別を選んで新規パーツを追加' : '閲覧専用のため操作できません'}
            </TooltipContent>
          </Tooltip>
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
          {!canEdit && (
            <Badge variant="outline" className="h-8 gap-1 rounded-md bg-muted px-2.5 text-xs text-muted-foreground">
              <Lock className="size-3.5" aria-hidden="true" />
              閲覧専用
            </Badge>
          )}
        </div>
      </div>

      <div
        role="group"
        aria-label="パネル切替"
        className="flex flex-wrap items-center gap-1 rounded-lg border bg-surface-subtle p-1 md:ms-auto"
      >
        <Button
          type="button"
          size="sm"
          variant={activeDrawer === 'diagnostics' ? 'secondary' : 'ghost'}
          aria-pressed={activeDrawer === 'diagnostics'}
          onClick={() => toggleDrawer('diagnostics')}
        >
          <Stethoscope />
          <span>診断</span>
          {diagnostics.length > 0 && (
            <Badge variant="warning" className="rounded-sm py-0 font-mono text-xs font-semibold tabular-nums">
              {diagnostics.length}
            </Badge>
          )}
        </Button>

        {!compact && secondaryActions.map(({ drawer, label, Icon, count }) => (
          <Button
            key={drawer}
            type="button"
            size="sm"
            variant={activeDrawer === drawer ? 'secondary' : 'ghost'}
            aria-pressed={activeDrawer === drawer}
            onClick={() => toggleDrawer(drawer)}
          >
            <Icon />
            <span>{label}</span>
            <PanelCount count={count} />
          </Button>
        ))}

        <Button
          type="button"
          size="sm"
          variant={activeDrawer === 'checklist' ? 'secondary' : 'ghost'}
          aria-pressed={activeDrawer === 'checklist'}
          onClick={() => toggleDrawer('checklist')}
        >
          <ListChecks />
          <span>配線チェック</span>
          <Badge variant="secondary" className="rounded-sm py-0 font-mono text-xs font-semibold tabular-nums">
            {doneChecks}/{totalChecks}
          </Badge>
        </Button>

        {compact && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="その他の盤面操作">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {secondaryActions.map(({ drawer, label, Icon, count }) => (
                <DropdownMenuItem
                  key={drawer}
                  onSelect={() => toggleDrawer(drawer)}
                >
                  <Icon />
                  <span>{label}</span>
                  <PanelCount count={count} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}

function PanelCount({ count }: { readonly count: number }) {
  if (count === 0) return null;

  return (
    <Badge variant="secondary" className="rounded-sm py-0 font-mono text-xs font-semibold tabular-nums">
      {count}
    </Badge>
  );
}
