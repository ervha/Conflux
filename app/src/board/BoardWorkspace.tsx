// 盤面（P06）と配線チェック（P09）・パーツ管理（P07）・タイムライン・診断を統合するワークスペース。
import { ReactFlowProvider, useReactFlow, type OnInit } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChannelBulkEditPanel } from '@/channels';
import { useCompactLayout } from '@/shell/useCompactLayout';
import { WiringChecklistPanel } from '@/checklist';
import { TooltipProvider } from '@/components/ui/tooltip';
import { orderedParts } from '@/data';
import type { CubeTypeId } from '@/domain';
import { nodeHeight } from '@/layout';
import {
  CubeTypePickerDialog,
  PartEditDialog,
  buildNewPartMeta,
  type PartEditorSession,
} from '@/parts';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { NODE } from '@/theme/dimensions';
import { BoardCanvas } from './BoardCanvas';
import { BoardPanelRail } from './BoardPanelRail';
import { BoardPartList } from './BoardPartList';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { EditHistoryPanel } from './EditHistoryPanel';
import { PartDeleteDialog } from './PartDeleteDialog';
import { SimControlBar } from './SimControlBar';
import { SimTimelinePanel } from './SimTimelinePanel';
import type { BoardWorkspaceProps, PartFlowNode, WireFlowEdge } from './types';

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function BoardWorkspaceInner({
  onEditPart,
  onConnectParts,
  theme = 'light',
  onInit,
}: BoardWorkspaceProps & { readonly onInit?: OnInit<PartFlowNode, WireFlowEdge> }) {
  const { fitView, zoomIn, zoomOut, setCenter } = useReactFlow<PartFlowNode, WireFlowEdge>();

  const spaceId = useSpaceStore((s) => s.spaceId);
  const content = useSpaceStore((s) => s.content);
  const canEdit = useSpaceStore((s) => s.canEdit);

  const circuit = useBoardStore((s) => s.circuit);
  const activeDrawer = useBoardStore((s) => s.activeDrawer);
  const simRunning = useBoardStore((s) => s.sim.isSimulationMode && !s.sim.isPaused);
  const speed = useBoardStore((s) => s.speed);
  const syncParts = useBoardStore((s) => s.syncParts);
  const setActiveDrawer = useBoardStore((s) => s.setActiveDrawer);
  const selectPart = useBoardStore((s) => s.selectPart);
  const setFocus = useBoardStore((s) => s.setFocus);

  const checked = useChecklistStore((s) => s.checked);
  const checklistLoading = useChecklistStore((s) => s.loading);
  const checklistError = useChecklistStore((s) => s.error);
  const toggleCheck = useChecklistStore((s) => s.toggle);
  const setManyChecks = useChecklistStore((s) => s.setMany);

  const prevSpaceIdRef = useRef<string | null>(null);
  const sessionNonceRef = useRef(0);
  const [pickerState, setPickerState] = useState<{
    readonly spaceId: string | null;
    readonly open: boolean;
  }>({ spaceId: null, open: false });
  const [editorState, setEditorState] = useState<PartEditorSession | null>(null);

  const [listOpen, setListOpen] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState<{
    readonly spaceId: string | null;
    readonly ids: readonly string[];
  } | null>(null);
  const deleteIds = deleteRequest?.spaceId === spaceId
    ? deleteRequest.ids.filter((id) => content.parts.has(id))
    : [];
  const requestDelete = useCallback((ids: readonly string[]) => setDeleteRequest({ spaceId, ids }), [spaceId]);

  const pickerOpen = pickerState.open && pickerState.spaceId === spaceId;
  const activeEditor = editorState && editorState.spaceId === spaceId ? editorState : null;
  const partDialogOpen = pickerOpen || activeEditor !== null || (canEdit && deleteIds.length > 0);

  const parts = useMemo(() => orderedParts(content), [content]);

  // スペース切り替え時はシミュレーション状態をリセットし、同一スペース内の編集時は状態を保って同期する。
  useEffect(() => {
    const spaceChanged = prevSpaceIdRef.current !== spaceId;
    prevSpaceIdRef.current = spaceId;
    syncParts(parts, { resetSimulation: spaceChanged });
  }, [spaceId, parts, syncParts]);

  // 実時間ミリ秒ベースのシミュレーションティック（評価ドキュメント P03・#13）。
  useEffect(() => {
    if (!simRunning) return;
    let lastAt = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(250, Math.max(0, now - lastAt));
      lastAt = now;
      const dtMs = Math.round(elapsed * speed);
      if (dtMs > 0) useBoardStore.getState().tick(dtMs);
    }, 50);
    return () => clearInterval(timer);
  }, [simRunning, speed]);

  // 評価ドキュメント P06: Ctrl+Z / Ctrl+Y は編集の Undo/Redo、シミュレーション履歴は [ / ] キーに分ける。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (partDialogOpen || isTextEditingTarget(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if (mod && !e.altKey && !e.shiftKey && lower === 'z') {
        e.preventDefault();
        if (useSpaceStore.getState().canEdit) useSpaceStore.getState().undo();
        return;
      }
      if (mod && !e.altKey && (lower === 'y' || (e.shiftKey && lower === 'z'))) {
        e.preventDefault();
        if (useSpaceStore.getState().canEdit) useSpaceStore.getState().redo();
        return;
      }
      if (!mod && !e.altKey && e.key === '[') {
        e.preventDefault();
        useBoardStore.getState().stepHistory(-1);
        return;
      }
      if (!mod && !e.altKey && e.key === ']') {
        e.preventDefault();
        useBoardStore.getState().stepHistory(1);
        return;
      }
      if (mod && !e.altKey && e.key === '0') {
        e.preventDefault();
        void fitView({ padding: 0.12, maxZoom: 1.2 });
        return;
      }
      if (mod && !e.altKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        void zoomIn();
        return;
      }
      if (mod && !e.altKey && e.key === '-') {
        e.preventDefault();
        void zoomOut();
        return;
      }
      const isDuplicate = mod && lower === 'd';
      const isDelete = !mod && (e.key === 'Delete' || e.key === 'Backspace');
      if (!e.altKey && !e.shiftKey && (isDuplicate || isDelete)) {
        if (e.defaultPrevented || e.isComposing || e.repeat) return;
        if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="alertdialog"]')) return;

        const space = useSpaceStore.getState();
        if (!space.canEdit) return;
        const selectedIds = useBoardStore.getState().nodes
          .filter((node) => node.selected && space.content.parts.has(node.id))
          .map((node) => node.id);
        const [id] = selectedIds;
        if (!id) return;

        e.preventDefault();
        if (isDuplicate) {
          if (selectedIds.length === 1) space.dispatch({ type: 'duplicatePart', id });
        } else if (listOpen) {
          requestDelete(selectedIds);
        } else if (selectedIds.length === 1) {
          space.dispatch({ type: 'deletePart', id });
        } else {
          space.dispatch({ type: 'bulkDelete', ids: selectedIds });
        }
        return;
      }
      if (e.key === 'Escape') {
        const board = useBoardStore.getState();
        board.setFocus(null);
        board.selectPart(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitView, zoomIn, zoomOut, partDialogOpen, listOpen, requestDelete]);

  const handleOpenAddPicker = useCallback(() => {
    const store = useSpaceStore.getState();
    if (!store.canEdit || !store.spaceId) return;
    setPickerState({ spaceId: store.spaceId, open: true });
  }, []);

  const handleSelectCubeType = useCallback((cubeType: CubeTypeId) => {
    const store = useSpaceStore.getState();
    setPickerState({ spaceId: null, open: false });
    if (!store.canEdit || !store.spaceId) return;
    sessionNonceRef.current += 1;
    setEditorState({
      spaceId: store.spaceId,
      nonce: sessionNonceRef.current,
      target: { mode: 'create', cubeType },
      initialMeta: buildNewPartMeta(store.spaceId),
      basePart: null,
    });
  }, []);

  const handleInternalEditPart = useCallback((partId: string) => {
    const store = useSpaceStore.getState();
    if (!store.canEdit || !store.spaceId) return;
    const part = store.content.parts.get(partId);
    if (!part) return;
    sessionNonceRef.current += 1;
    setEditorState({
      spaceId: store.spaceId,
      nonce: sessionNonceRef.current,
      target: { mode: 'edit', partId },
      initialMeta: {
        id: part.id,
        spaceId: part.spaceId,
        order: part.order,
        x: part.x,
        y: part.y,
      },
      basePart: structuredClone(part),
    });
  }, []);

  const effectiveOnEditPart = onEditPart ?? handleInternalEditPart;

  const compact = useCompactLayout();
  const handleJumpToPart = useCallback(
    (partId: string) => {
      const part = circuit.partById.get(partId);
      if (!part) return;
      setListOpen(false);
      if (compact) setActiveDrawer('none');
      void setCenter(part.x + NODE.width / 2, part.y + nodeHeight(part) / 2, { zoom: 1 });
    },
    [circuit, compact, setActiveDrawer, setCenter],
  );

  const handleSelectPart = useCallback((partId: string) => {
    selectPart(partId);
    handleJumpToPart(partId);
  }, [selectPart, handleJumpToPart]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SimControlBar
        compact={compact}
        onAddPart={handleOpenAddPicker}
        onSelectPart={handleSelectPart}
        listOpen={listOpen}
        onListOpenChange={setListOpen}
      />
      <div className="relative flex min-h-0 flex-1">
        <div inert={compact && activeDrawer !== 'none'} className="relative min-w-0 flex-1">
          <div className={listOpen ? 'invisible h-full' : 'h-full'} inert={listOpen}>
            <BoardCanvas
              onEditPart={effectiveOnEditPart}
              onDeleteParts={requestDelete}
              onConnectParts={onConnectParts}
              theme={theme}
              onInit={onInit}
            />
          </div>
          <BoardPartList
            key={spaceId}
            open={listOpen}
            parts={parts}
            onEditPart={effectiveOnEditPart}
            onDeleteParts={requestDelete}
          />
        </div>
        {activeDrawer !== 'none' && (
          <aside
            aria-label="補助パネル"
            className="board-sheet fixed inset-0 z-40 w-full bg-card md:static md:z-20 md:w-92 md:shrink-0 md:border-l"
          >
            {activeDrawer === 'checklist' && (
              <WiringChecklistPanel
                key={spaceId}
                spaceName={content.name}
                parts={parts}
                memos={content.memos}
                checked={checked}
                canEdit={canEdit}
                loading={checklistLoading}
                error={checklistError}
                onToggle={(partId, rowId) => toggleCheck(partId, rowId)}
                onSetMany={(entries) => setManyChecks(entries)}
                onSaveMemo={(ch, text) => {
                  useSpaceStore.getState().dispatch({ type: 'setMemo', ch, text, debounced: false });
                }}
                onFocusChannel={(ch) => setFocus(ch)}
                onClose={() => setActiveDrawer('none')}
              />
            )}
            {activeDrawer === 'timeline' && <SimTimelinePanel onClose={() => setActiveDrawer('none')} />}
            {activeDrawer === 'diagnostics' && (
              <DiagnosticsPanel onJumpToPart={handleJumpToPart} onClose={() => setActiveDrawer('none')} />
            )}
            {activeDrawer === 'history' && (
              <EditHistoryPanel onClose={() => setActiveDrawer('none')} />
            )}
            {activeDrawer === 'channels' && (
              <ChannelBulkEditPanel onClose={() => setActiveDrawer('none')} />
            )}
          </aside>
        )}
        {!compact && <BoardPanelRail parts={parts} />}
      </div>

      <CubeTypePickerDialog
        open={pickerOpen}
        onOpenChange={(open) => setPickerState({ spaceId: open ? spaceId : null, open })}
        onSelectCubeType={handleSelectCubeType}
      />
      <PartDeleteDialog ids={deleteIds} onClose={() => setDeleteRequest(null)} />
      <PartEditDialog session={activeEditor} onClose={() => setEditorState(null)} />
    </div>
  );
}

export function BoardWorkspace(
  props: BoardWorkspaceProps & { readonly onInit?: OnInit<PartFlowNode, WireFlowEdge> },
) {
  return (
    <TooltipProvider delayDuration={350}>
      <ReactFlowProvider>
        <BoardWorkspaceInner {...props} />
      </ReactFlowProvider>
    </TooltipProvider>
  );
}
