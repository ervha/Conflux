// React Flow 13 による盤面キャンバス（P06）。
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  ReactFlow,
  useReactFlow,
  useViewportStore,
  type OnConnectEnd,
  type EdgeTypes,
  type NodeTypes,
  type OnInit,
  type OnNodeDrag,
  type ViewportStore,
} from '@xyflow/react';
import {
  AlertTriangle,
  Copy,
  Crosshair,
  Download,
  Focus,
  Grid,
  ImageDown,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minus,
  Pencil,
  Plus,
  Spline,
  Trash2,
  Workflow,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { memo, useCallback, useMemo, useState, type MouseEvent, type ReactNode, type Ref } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Toggle } from '@/components/ui/toggle';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { orderedParts } from '@/data';
import { CUBE_TYPES, formatChannel, getCubeLabel, sortConnectRows } from '@/domain';
import { GRID_SIZE, nodeHeight, parseRowHandleId } from '@/layout';
import { useBoardStore } from '@/stores/useBoardStore';
import { selectBoardContent, useSpaceStore } from '@/stores/useSpaceStore';
import { recordTelemetryEvent } from '@/telemetry/browser';
import { NODE } from '@/theme/dimensions';
import { BoardEmphasisContext, partSelectionEmphasis } from './boardEmphasis';
import { channelColor } from './channelColors';
import { categoryMinimapColor } from './cubeMeta';
import { NEW_CONNECTION_HANDLE_ID } from './dragConnectionOptions';
import { DragConnectionPopover, type ConnectionDrop } from './DragConnectionPopover';
import { exportBoardPng } from './exportPng';
import { exportBoardSvg } from './exportSvg';
import { NodeActionsContext } from './nodeActionsContext';
import { PartNode } from './PartNode';
import {
  LOD_ZOOM_THRESHOLD,
  type PartFlowNode,
  type WireFlowEdge,
} from './types';
import { useRightButtonPan } from './useRightButtonPan';
import { WireEdge } from './WireEdge';

const nodeTypes: NodeTypes = { part: PartNode };
const edgeTypes: EdgeTypes = { wire: WireEdge };
const FIT_VIEW_OPTIONS = { padding: 0.12, maxZoom: 1.2 } as const;

const MULTI_SELECTION_KEYS = ['Shift', 'Control', 'Meta'];

const selectZoomPercent = (s: ViewportStore) => Math.round(s.transform[2] * 100);
const selectSimplified = (s: ViewportStore) => s.transform[2] < LOD_ZOOM_THRESHOLD;

interface NodeMenuState {
  readonly partId: string;
  readonly x: number;
  readonly y: number;
}

export interface BoardCanvasProps {
  readonly onEditPart?: (partId: string) => void;
  readonly overlay?: ReactNode;
  readonly viewportRef?: Ref<HTMLDivElement>;
  readonly onCreateTemplate?: (() => void) | undefined;
  readonly onDeleteParts: (partIds: readonly string[]) => void;
  readonly theme?: 'light' | 'dark';
  readonly onInit?: OnInit<PartFlowNode, WireFlowEdge>;
}

// ズーム率の購読をキャンバス本体から切り離し、パン/ズーム中に ReactFlow 全体が再描画されないようにする。
const ZoomHud = memo(function ZoomHud() {
  const { fitView, zoomIn, zoomOut } = useReactFlow<PartFlowNode, WireFlowEdge>();
  const zoomPercent = useViewportStore(selectZoomPercent);
  const simplified = useViewportStore(selectSimplified);

  return (
    <div className="board-zoom-controls absolute right-3 bottom-14 z-10 flex items-center gap-1 rounded-lg border bg-board-hud p-1 shadow-xs backdrop-blur-xs sm:bottom-10">
      {simplified && (
        <Badge variant="secondary" className="rounded-sm px-1.5 py-0 text-[10px]">
          簡略表示
        </Badge>
      )}
      <span className="px-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
        {zoomPercent}%
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="縮小"
            onClick={() => void zoomOut()}
          >
            <Minus />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="text-[11px]">縮小 (Ctrl+-)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="拡大"
            onClick={() => void zoomIn()}
          >
            <Plus />
          </Button>
        </TooltipTrigger>
        <TooltipContent className="text-[11px]">拡大 (Ctrl+=)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label="全体表示"
            onClick={() => void fitView(FIT_VIEW_OPTIONS)}
          >
            <Maximize2 />
            全体
          </Button>
        </TooltipTrigger>
        <TooltipContent className="text-[11px]">全体を表示 (Ctrl+0)</TooltipContent>
      </Tooltip>
    </div>
  );
});

export function BoardCanvas({
  onEditPart,
  onDeleteParts,
  onCreateTemplate,
  overlay,
  viewportRef,
  theme = 'light',
  onInit,
}: BoardCanvasProps) {
  const { getZoom, setCenter } = useReactFlow<PartFlowNode, WireFlowEdge>();

  const spaceId = useSpaceStore((s) => s.spaceId);
  const content = useSpaceStore(selectBoardContent);
  const canEdit = useSpaceStore((s) => s.canEdit);
  const dispatch = useSpaceStore((s) => s.dispatch);

  const nodes = useBoardStore((s) => s.nodes);
  const edges = useBoardStore((s) => s.edges);
  const selectedPartIds = useBoardStore(useShallow((s) => s.nodes.filter((node) => node.selected).map((node) => node.id)));
  const partEmphasis = useMemo(() => partSelectionEmphasis(selectedPartIds, edges), [selectedPartIds, edges]);
  const circuit = useBoardStore((s) => s.circuit);
  const isSimMode = useBoardStore((s) => s.sim.isSimulationMode);
  const snapToGrid = useBoardStore((s) => s.snapToGrid);
  const orthogonal = useBoardStore((s) => s.orthogonal);
  const showMinimap = useBoardStore((s) => s.showMinimap);
  const hasUnconnected = useBoardStore((s) => s.hasUnconnected);
  const setPreference = useBoardStore((s) => s.setPreference);
  const setFocus = useBoardStore((s) => s.setFocus);
  const setActiveDrawer = useBoardStore((s) => s.setActiveDrawer);
  const onNodesChange = useBoardStore((s) => s.onNodesChange);
  const commitPositions = useBoardStore((s) => s.commitPositions);

  const [menu, setMenu] = useState<NodeMenuState | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const simplified = useViewportStore(selectSimplified);
  const connectable = canEdit && !isSimMode && !simplified;
  const [drop, setDrop] = useState<(ConnectionDrop & {
    readonly spaceId: typeof spaceId;
    readonly parts: typeof content.parts;
  }) | null>(null);
  if (drop && (!connectable || drop.spaceId !== spaceId)) setDrop(null);
  const menuPart = menu ? circuit.partById.get(menu.partId) : undefined;
  const handleOpenMenu = useCallback((partId: string, anchor: { x: number; y: number }) => {
    setMenu({ partId, x: anchor.x, y: anchor.y });
  }, []);

  const rightButtonPan = useRightButtonPan(spaceId, handleOpenMenu);

  const nodeActions = useMemo(
    () => ({ onOpenMenu: handleOpenMenu, onEditPart, connectable }),
    [handleOpenMenu, onEditPart, connectable],
  );

  const handleNodeDragStop = useCallback<OnNodeDrag<PartFlowNode>>(
    (_event, _node, dragged) => {
      commitPositions(
        dragged.map((n) => n.id),
        dispatch,
        canEdit,
      );
    },
    [commitPositions, dispatch, canEdit],
  );

  const handleNodeContextMenu = useCallback((event: MouseEvent, node: PartFlowNode) => {
    event.preventDefault();
    setMenu({ partId: node.id, x: event.clientX, y: event.clientY });
  }, []);

  const handleNodeDoubleClick = useCallback(
    (_event: MouseEvent, node: PartFlowNode) => {
      if (canEdit && !isSimMode && onEditPart) onEditPart(node.id);
    },
    [canEdit, isSimMode, onEditPart],
  );

  const handlePaneClick = useCallback(() => {
    setMenu(null);
    setFocus(null);
  }, [setFocus]);

  const canConnectNow = useCallback(() => (
    useSpaceStore.getState().spaceId === spaceId &&
    useSpaceStore.getState().canEdit &&
    !useBoardStore.getState().sim.isSimulationMode &&
    getZoom() >= LOD_ZOOM_THRESHOLD
  ), [getZoom, spaceId]);

  const handleConnectEnd = useCallback<OnConnectEnd>((event, { fromNode, fromHandle }) => {
    if (!canConnectNow() || !fromNode || !fromHandle || event.type === 'touchcancel') return;
    const sourceRow = parseRowHandleId(fromHandle.id);
    if (!sourceRow && fromHandle.id !== NEW_CONNECTION_HANDLE_ID) return;
    const point = 'changedTouches' in event ? event.changedTouches[0] : event;
    if (!point) return;
    const element = 'changedTouches' in event
      ? document.elementFromPoint(point.clientX, point.clientY)
      : event.target;
    const targetPartId = element instanceof Element
      ? element.closest<HTMLElement>('[data-connection-part]')?.dataset.connectionPart
      : undefined;
    if (!targetPartId) return;
    setDrop({
      spaceId,
      parts: useSpaceStore.getState().content.parts,
      request: { sourcePartId: fromNode.id, sourceRowId: sourceRow?.rowId ?? null, targetPartId },
      x: point.clientX,
      y: point.clientY,
    });
  }, [canConnectNow, spaceId]);

  const minimapNodeColor = useCallback(
    (n: PartFlowNode) => {
      const part = useBoardStore.getState().circuit.partById.get(n.id);
      return part ? categoryMinimapColor(CUBE_TYPES[part.cubeType].category, theme === 'dark') : '#64748b';
    },
    [theme],
  );

  const menuChannels = useMemo(() => {
    if (!menuPart) return [];
    const seen = new Set<number>();
    const list: number[] = [];
    for (const r of sortConnectRows(menuPart.connects)) {
      if (!seen.has(r.channel)) {
        seen.add(r.channel);
        list.push(r.channel);
      }
    }
    return list;
  }, [menuPart]);

  const handleExportPng = async () => {
    const parts = orderedParts(content);
    setExporting(true);
    setExportError(null);
    try {
      await exportBoardPng(parts, { orthogonal, theme });
      recordTelemetryEvent('export_png');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'PNG 書き出しに失敗しました。');
    } finally {
      setExporting(false);
    }
  };

  const handleExportSvg = () => {
    const parts = orderedParts(content);
    setExportError(null);
    try {
      exportBoardSvg(parts, { orthogonal, theme });
      recordTelemetryEvent('export_svg');
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'SVG 書き出しに失敗しました。');
    }
  };

  return (
    <NodeActionsContext.Provider value={nodeActions}>
      <div className="flex h-full w-full flex-col bg-board-canvas">
        {hasUnconnected && (
          <div className="hidden shrink-0 items-center justify-between gap-2 border-b border-board-warning/35 bg-board-warning-subtle/85 px-3 py-1 text-xs text-board-warning md:flex">
            <span className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              未接続のチャンネルがあります
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="border-board-warning/45 bg-background/85 text-board-warning hover:bg-background"
              onClick={() => setActiveDrawer('diagnostics')}
            >
              診断を開く
            </Button>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-destructive/35 bg-board-danger-subtle px-3 py-1 text-xs text-board-danger-ink"
          >
            <span>{exportError}</span>
            <button type="button" onClick={() => setExportError(null)} className="underline">
              閉じる
            </button>
          </div>
        )}

        <div ref={viewportRef} className="relative min-h-0 flex-1">
          {overlay}
          {connectable && drop && drop.spaceId === spaceId && (
            <DragConnectionPopover
              drop={drop}
              parts={drop.parts}
              onClose={() => setDrop(null)}
              onConnect={(command) => canConnectNow() && dispatch(command).stats.docWrites > 0}
            />
          )}
          <BoardEmphasisContext.Provider value={partEmphasis}>
            <ReactFlow<PartFlowNode, WireFlowEdge>
              key={spaceId ?? 'empty'}
              className="board-flow"
              zoomOnPinch
              panOnDrag
              {...rightButtonPan}
              onInit={onInit}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onNodeDragStop={handleNodeDragStop}
              onNodeContextMenu={handleNodeContextMenu}
              onNodeDoubleClick={handleNodeDoubleClick}
              onPaneClick={handlePaneClick}
              onConnectEnd={connectable ? handleConnectEnd : undefined}
              connectOnClick={false}
              connectionMode={ConnectionMode.Loose}
              nodesConnectable={connectable}
              nodesDraggable={canEdit}
              edgesFocusable={false}
              selectionKeyCode="Shift"
              multiSelectionKeyCode={MULTI_SELECTION_KEYS}
              deleteKeyCode={null}
              zoomOnDoubleClick={false}
              onlyRenderVisibleElements={true}
              minZoom={0.05}
              maxZoom={4}
              fitView
              fitViewOptions={FIT_VIEW_OPTIONS}
            >
              <Background variant={BackgroundVariant.Lines} gap={GRID_SIZE} color="var(--board-grid)" />
              {showMinimap && (
                <MiniMap<PartFlowNode>
                  position="top-right"
                  pannable
                  zoomable
                  ariaLabel="盤面ミニマップ"
                  bgColor="var(--board-node)"
                  maskColor={theme === 'dark' ? 'rgba(15, 23, 42, 0.55)' : 'rgba(226, 232, 240, 0.65)'}
                  nodeColor={minimapNodeColor}
                  className="!rounded-lg !border !border-border !shadow-xs"
                />
              )}
            </ReactFlow>
          </BoardEmphasisContext.Provider>

          {nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <Card className="gap-0 px-5 py-4 text-center text-sm text-muted-foreground shadow-xs">
                このスペースにはパーツがありません。
              </Card>
            </div>
          )}

          {/* 左下ドック: 配線形・吸着・ミニマップ・PNG 書き出し */}
          <div className="board-dock absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-1 rounded-lg border bg-board-hud p-1 shadow-xs backdrop-blur-xs">
            <Tooltip>
              <TooltipTrigger asChild>
                <Toggle
                  size="xs"
                  pressed={orthogonal}
                  onPressedChange={(v) => setPreference('orthogonal', v)}
                  aria-label="直角配線の切り替え"
                >
                  {orthogonal ? <Workflow /> : <Spline />}
                  {orthogonal ? '直角配線' : '曲線配線'}
                </Toggle>
              </TooltipTrigger>
              <TooltipContent className="text-[11px]">{orthogonal ? '曲線配線へ切り替え' : '直角配線へ切り替え'}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Toggle
                  size="xs"
                  pressed={snapToGrid}
                  onPressedChange={(v) => setPreference('snapToGrid', v)}
                  aria-label="40px 格子吸着の切り替え"
                >
                  <Grid />
                  40px吸着
                </Toggle>
              </TooltipTrigger>
              <TooltipContent className="text-[11px]">ドラッグ終了時に 40px 格子へ吸着</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Toggle
                  size="xs"
                  pressed={showMinimap}
                  onPressedChange={(v) => setPreference('showMinimap', v)}
                  aria-label="ミニマップ表示の切り替え"
                >
                  <MapIcon />
                  ミニマップ
                </Toggle>
              </TooltipTrigger>
              <TooltipContent className="text-[11px]">右上のミニマップ表示を切り替え</TooltipContent>
            </Tooltip>
            <Separator orientation="vertical" className="mx-0.5 h-4" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={exporting || nodes.length === 0}
                  onClick={() => void handleExportPng()}
                >
                  <ImageDown />
                  {exporting ? '書き出し中...' : 'PNG保存'}
                </Button>
              </TooltipTrigger>
              <TooltipContent className="text-[11px]">盤面全体を PNG 画像として保存</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={exporting || nodes.length === 0}
                  onClick={handleExportSvg}
                >
                  <Download />
                  SVG保存
                </Button>
              </TooltipTrigger>
              <TooltipContent className="text-[11px]">盤面全体を SVG ファイルとして保存</TooltipContent>
            </Tooltip>
          </div>

          {/* 右下（React Flow 帰属表示の上）: ズーム・全体表示・簡略表示状態 */}
          <ZoomHud />
        </div>

        {/* ノード操作メニュー（右クリックおよびノード内メニューボタンから開く） */}
        <DropdownMenu
          open={Boolean(menu && menuPart)}
          onOpenChange={(open) => {
            if (!open) setMenu(null);
          }}
        >
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="pointer-events-none fixed size-px opacity-0"
              style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
            />
          </DropdownMenuTrigger>
          {menuPart && (
            <DropdownMenuContent
              align="start"
              className="w-56"
              aria-label={`${menuPart.name}の操作メニュー`}
            >
              <DropdownMenuLabel className="py-1.5">
                <p className="truncate text-xs font-semibold text-foreground">{menuPart.name}</p>
                <p className="truncate text-xs font-normal text-muted-foreground">
                  {getCubeLabel(menuPart.cubeType)}
                </p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  void setCenter(menuPart.x + NODE.width / 2, menuPart.y + nodeHeight(menuPart) / 2, {
                    zoom: 1,
                  });
                }}
              >
                <Crosshair aria-hidden="true" />
                中央に表示
              </DropdownMenuItem>
              {menuChannels.slice(0, 3).map((ch) => (
                <DropdownMenuItem key={ch} onSelect={() => setFocus(ch)}>
                  <Focus aria-hidden="true" />
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: channelColor(ch) }}
                  />
                  <span className="font-mono tabular-nums">CH {formatChannel(ch)}</span> を強調
                </DropdownMenuItem>
              ))}
              {onCreateTemplate && selectedPartIds.length > 1 && selectedPartIds.includes(menuPart.id) && (
                <DropdownMenuItem onSelect={onCreateTemplate}>選択中のパーツから作成</DropdownMenuItem>
              )}
              {canEdit ? (
                <>
                  <DropdownMenuSeparator />
                  {onEditPart && (
                    <DropdownMenuItem onSelect={() => onEditPart(menuPart.id)}>
                      <Pencil aria-hidden="true" />
                      パーツを編集
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => dispatch({ type: 'duplicatePart', id: menuPart.id })}>
                    <Copy aria-hidden="true" />
                    複製
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => onDeleteParts(
                      selectedPartIds.includes(menuPart.id) ? selectedPartIds : [menuPart.id],
                    )}
                  >
                    <Trash2 aria-hidden="true" />
                    削除
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  <DropdownMenuSeparator />
                  <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-muted-foreground">
                    <Lock className="size-3 shrink-0" aria-hidden="true" />
                    <span>閲覧専用のため編集できません</span>
                  </div>
                </>
              )}
            </DropdownMenuContent>
          )}
        </DropdownMenu>
      </div>
    </NodeActionsContext.Provider>
  );
}
