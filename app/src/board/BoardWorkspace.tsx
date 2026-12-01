// 盤面（P06）と配線チェック（P09）・パーツ管理（P07）・タイムライン・診断を統合するワークスペース。
import { ReactFlowProvider, useReactFlow, type OnInit } from '@xyflow/react';
import { Minimize } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChannelBulkEditPanel } from '@/channels';
import { useCompactLayout } from '@/shell/useCompactLayout';
import { WiringChecklistPanel } from '@/checklist';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { orderedParts, toChannelMemos } from '@/data';
import type { CubeTypeId } from '@/domain';
import { nodeHeight, type Point } from '@/layout';
import {
  CubeTypePickerDialog,
  PartEditDialog,
  buildNewPartMeta,
  type PartEditorSession,
} from '@/parts';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { selectBoardContent, useSpaceStore } from '@/stores/useSpaceStore';
import { TemplateDialog } from '@/templates/TemplateDialog';
import { TemplatePanel } from '@/templates/TemplatePanel';
import { centeredTemplateOrigin } from '@/templates/placement';
import type { PartTemplate } from '@/templates/schema';
import { planTemplateApplication } from '@/templates/template';
import { useTemplateManager } from '@/templates/useTemplateManager';
import { summarizeVersionRestore } from '@/versions/restore';
import { NODE } from '@/theme/dimensions';
import { useBoardChecks } from './useBoardChecks';
import { BoardCanvas } from './BoardCanvas';
import { BoardPanelRail } from './BoardPanelRail';
import { BoardPartList } from './BoardPartList';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { EditHistoryPanel } from './EditHistoryPanel';
import { NamedVersionDialog } from './NamedVersionDialog';
import { NamedVersionList } from './NamedVersionList';
import { useNamedVersionActions } from './namedVersionActions';
import { PartDeleteDialog } from './PartDeleteDialog';
import { SimControlBar } from './SimControlBar';
import { SimTimelinePanel } from './SimTimelinePanel';
import { TemplatePlacement } from './TemplatePlacement';
import { VersionPreviewBanner } from './VersionPreviewBanner';
import type { BoardWorkspaceProps, PartFlowNode, WireFlowEdge } from './types';

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function BoardWorkspaceInner({
  onEditPart,
  onDuplicateVersion,
  personalTemplates,
  sharedTemplates = null,
  theme = 'light',
  onInit,
  fullscreen = false,
  onFullscreenChange,
}: BoardWorkspaceProps & { readonly onInit?: OnInit<PartFlowNode, WireFlowEdge> }) {
  const { fitView, zoomIn, zoomOut, setCenter, screenToFlowPosition } = useReactFlow<PartFlowNode, WireFlowEdge>();

  const spaceId = useSpaceStore((s) => s.spaceId);
  const session = useSpaceStore((s) => s.session);
  const content = useSpaceStore(selectBoardContent);
  const liveContent = useSpaceStore((s) => s.content);
  const versionPreview = useSpaceStore((s) => s.versionPreview);
  const versions = useSpaceStore((s) => s.versions);
  const versionControls = useNamedVersionActions(onDuplicateVersion, sharedTemplates);
  const versionDialogOpen = versionControls.action !== null;
  const closeVersionPreview = useSpaceStore((s) => s.closeVersionPreview);
  const summary = useMemo(
    () => versionPreview ? summarizeVersionRestore(liveContent, versionPreview.content) : null,
    [liveContent, versionPreview],
  );
  const hasTemplates = !versionPreview && Boolean(personalTemplates);
  const canEdit = useSpaceStore((s) => s.canEdit);

  const hasSelection = useBoardStore((s) => s.nodes.some((node) => node.selected && content.parts.has(node.id)));
  const templates = useTemplateManager(personalTemplates, sharedTemplates);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<{ session: typeof session; template: PartTemplate }>();
  const activePlacement = canEdit && placement?.session === session ? placement.template : null;
  const appliedSelection = useRef<{ session: typeof session; ids: ReadonlySet<string> } | null>(null);

  const circuit = useBoardStore((s) => s.circuit);
  const activeDrawer = useBoardStore((s) => s.activeDrawer);
  const simRunning = useBoardStore((s) => s.sim.isSimulationMode && !s.sim.isPaused);
  const syncParts = useBoardStore((s) => s.syncParts);
  const setActiveDrawer = useBoardStore((s) => s.setActiveDrawer);
  const selectPart = useBoardStore((s) => s.selectPart);
  const setFocus = useBoardStore((s) => s.setFocus);

  const checked = useBoardChecks();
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
  useLayoutEffect(() => {
    const spaceChanged = prevSpaceIdRef.current !== spaceId;
    prevSpaceIdRef.current = spaceId;
    const selection = appliedSelection.current;
    appliedSelection.current = null;
    syncParts(parts, {
      resetSimulation: spaceChanged,
      ...(selection?.session === session ? { selectIds: selection.ids } : {}),
    });
  }, [spaceId, session, parts, syncParts]);

  // 実時間ミリ秒ベースのシミュレーションティック（評価ドキュメント P03・#13）。
  useEffect(() => {
    if (!simRunning) return;
    let lastAt = performance.now();
    let elapsedMs = 0;
    const accumulate = (now: number, speed: number) => {
      elapsedMs += Math.min(250, Math.max(0, now - lastAt)) * speed;
      lastAt = Math.max(lastAt, now);
    };
    const unsubscribe = useBoardStore.subscribe((state, prev) => {
      if (state.speed !== prev.speed) accumulate(performance.now(), prev.speed);
    });
    const advance = (now: number) => {
      const { sim, speed, tick } = useBoardStore.getState();
      if (sim.isSimulationMode && !sim.isPaused) {
        accumulate(now, speed);
        const dtMs = Math.floor(elapsedMs);
        elapsedMs -= dtMs;
        if (dtMs > 0) tick(dtMs);
      }
      frame = requestAnimationFrame(advance);
    };
    let frame = requestAnimationFrame(advance);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [simRunning]);

  // 評価ドキュメント P06: Ctrl+Z / Ctrl+Y は編集の Undo/Redo、シミュレーション履歴は [ / ] キーに分ける。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (versionDialogOpen) return;
      if (activePlacement) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPlacement(undefined);
        }
        return;
      }
      if (partDialogOpen || templates.request || isTextEditingTarget(e.target)) return;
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
  }, [fitView, zoomIn, zoomOut, partDialogOpen, listOpen, requestDelete, activePlacement, templates.request, versionDialogOpen]);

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
  const enterFullscreenRef = useRef<HTMLButtonElement>(null);
  const exitFullscreenRef = useRef<HTMLButtonElement>(null);
  const wasFullscreen = useRef(false);
  useLayoutEffect(() => {
    if (fullscreen) exitFullscreenRef.current?.focus();
    else if (wasFullscreen.current) enterFullscreenRef.current?.focus();
    wasFullscreen.current = fullscreen;
  }, [fullscreen]);

  const enterFullscreen = () => {
    setListOpen(false);
    setActiveDrawer('none');
    onFullscreenChange?.(true);
  };

  function applyTemplate(template: PartTemplate, origin: Point) {
    templates.clearError();
    const board = useSpaceStore.getState();
    try {
      if (!board.canEdit || board.session !== session) throw new Error('この盤面を編集する権限がありません。');
      const { done } = board.dispatch({ type: 'applyTemplate', template, origin });
      const { content: updated } = useSpaceStore.getState();
      appliedSelection.current = {
        session,
        ids: new Set([...updated.parts.keys()].filter((id) => !board.content.parts.has(id))),
      };
      setListOpen(false);
      if (compact) setActiveDrawer('none');
      void done.catch((error: unknown) => templates.report(error, '配置したパーツを保存できませんでした。'));
    } catch (error) {
      templates.report(error, 'テンプレートを適用できませんでした。');
    }
  }

  function startTemplateApplication(template: PartTemplate, mode: 'center' | 'pointer') {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const { left, top, width, height } = viewport.getBoundingClientRect();
    const center = screenToFlowPosition({ x: left + width / 2, y: top + height / 2 }, { snapToGrid: false });
    const origin = centeredTemplateOrigin(template.parts, center);
    if (mode === 'center') {
      applyTemplate(template, origin);
      return;
    }
    try {
      const board = useSpaceStore.getState();
      if (!board.canEdit || board.session !== session) throw new Error('この盤面を編集する権限がありません。');
      planTemplateApplication(template, orderedParts(board.content), toChannelMemos(board.content.memos), origin);
      templates.clearError();
      setListOpen(false);
      setActiveDrawer('none');
      setPlacement({ session, template });
    } catch (error) {
      templates.report(error, 'テンプレートを配置できませんでした。');
    }
  }

  const createPersonalTemplate = hasTemplates ? () => templates.create('personal') : undefined;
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
      {versionPreview && summary && (
        <VersionPreviewBanner name={versionPreview.version.name} summary={summary} onClose={closeVersionPreview}>
          {versionControls.canWrite && (
            <Button size="sm" variant="outline" disabled={versionControls.busy} onClick={() => versionControls.restore(versionPreview.version)}>復元</Button>
          )}
          {versionControls.canDuplicate && (
            <Button size="sm" variant="outline" disabled={versionControls.busy} onClick={() => versionControls.duplicate(versionPreview.version)}>別スペースで開く</Button>
          )}
          <Button size="sm" variant="outline" disabled={versionControls.busy} onClick={() => versionControls.download(versionPreview.version)}>書き出し</Button>
        </VersionPreviewBanner>
      )}
      {versionControls.error && !versionControls.action && (
        <div role="alert" className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-3 py-2 text-xs text-board-danger-ink">
          <span>{versionControls.error}</span>
          <Button size="xs" variant="ghost" onClick={versionControls.clearError}>閉じる</Button>
        </div>
      )}
      {versionControls.action && <NamedVersionDialog action={versionControls.action} controls={versionControls} />}
      {!fullscreen && (
        <SimControlBar
          compact={compact}
          hasTemplates={hasTemplates}
          onAddPart={handleOpenAddPicker}
          onSelectPart={handleSelectPart}
          listOpen={listOpen}
          onListOpenChange={setListOpen}
          fullscreenButtonRef={enterFullscreenRef}
          onEnterFullscreen={onFullscreenChange ? enterFullscreen : undefined}
        />
      )}
      {!fullscreen && templates.error && !templates.request && activeDrawer !== 'templates' && (
        <div role="alert" className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-3 py-1 text-xs text-board-danger-ink">
          <span>{templates.error}</span>
          <button type="button" className="underline" onClick={templates.clearError}>閉じる</button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div inert={compact && activeDrawer !== 'none'} className="relative min-w-0 flex-1">
          <div className={listOpen ? 'invisible h-full' : 'h-full'} inert={listOpen}>
            <BoardCanvas
              onEditPart={effectiveOnEditPart}
              onDeleteParts={requestDelete}
              onCreateTemplate={createPersonalTemplate}
              viewportRef={viewportRef}
              overlay={activePlacement && !listOpen && activeDrawer === 'none' && (
                <TemplatePlacement
                  template={activePlacement}
                  parts={parts}
                  onConfirm={(origin) => {
                    setPlacement(undefined);
                    applyTemplate(activePlacement, origin);
                  }}
                  onCancel={() => setPlacement(undefined)}
                />
              )}
              theme={theme}
              onInit={onInit}
            />
          </div>
          {fullscreen && (
            <Button
              ref={exitFullscreenRef}
              type="button"
              size="icon-sm"
              variant="outline"
              className="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] z-10 bg-board-hud"
              aria-label="全画面を終了"
              title="全画面を終了"
              onClick={() => onFullscreenChange?.(false)}
            >
              <Minimize />
            </Button>
          )}
          <BoardPartList
            key={spaceId}
            open={listOpen}
            parts={parts}
            onEditPart={effectiveOnEditPart}
            onDeleteParts={requestDelete}
            onCreateTemplate={createPersonalTemplate}
          />
        </div>
        {activeDrawer !== 'none' && (
          <aside
            aria-label="補助パネル"
            className={`board-sheet inset-0 z-40 w-full bg-card md:static md:z-20 md:w-92 md:shrink-0 md:border-l ${versionPreview ? 'absolute max-h-full' : 'fixed'}`}
          >
            {activeDrawer === 'templates' && hasTemplates && personalTemplates && (
              <TemplatePanel
                scope={templates.scope}
                onScopeChange={templates.setScope}
                personal={personalTemplates}
                shared={sharedTemplates}
                revision={templates.revision}
                canEdit={canEdit}
                hasSelection={hasSelection}
                busy={templates.busy}
                error={templates.request ? null : templates.error}
                notice={templates.notice}
                onDismissError={templates.clearError}
                onClose={() => setActiveDrawer('none')}
                onCreate={() => templates.create(templates.scope)}
                onApply={(entry, mode) => startTemplateApplication(entry.template, mode)}
                onChange={templates.change}
                onImportFile={templates.importFile}
                onExportFile={templates.exportFile}
              />
            )}
            {activeDrawer === 'checklist' && (
              <WiringChecklistPanel
                key={spaceId}
                spaceName={content.name}
                parts={parts}
                memos={content.memos}
                checked={checked}
                canEdit={canEdit}
                loading={!versionPreview && checklistLoading}
                error={versionPreview ? null : checklistError}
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
              <EditHistoryPanel
                key={spaceId}
                onClose={() => setActiveDrawer('none')}
                versions={versions ? <NamedVersionList storage={versions} controls={versionControls} /> : undefined}
              />
            )}
            {activeDrawer === 'channels' && (
              <ChannelBulkEditPanel onClose={() => setActiveDrawer('none')} />
            )}
          </aside>
        )}
        {!compact && <BoardPanelRail parts={parts} hasTemplates={hasTemplates} />}
      </div>

      <CubeTypePickerDialog
        open={pickerOpen}
        onOpenChange={(open) => setPickerState({ spaceId: open ? spaceId : null, open })}
        onSelectCubeType={handleSelectCubeType}
      />
      <PartDeleteDialog ids={deleteIds} onClose={() => setDeleteRequest(null)} />
      <PartEditDialog session={activeEditor} onClose={() => setEditorState(null)} />
      {templates.request && (
        <TemplateDialog request={templates.request} busy={templates.busy} error={templates.error} onClose={templates.closeDialog} onSubmit={templates.submit} />
      )}
    </div>
  );
}

export function BoardWorkspace(
  props: BoardWorkspaceProps & { readonly onInit?: OnInit<PartFlowNode, WireFlowEdge> },
) {
  const previewId = useSpaceStore((s) => s.versionPreview?.version.id);
  const setActiveDrawer = useBoardStore((s) => s.setActiveDrawer);
  useLayoutEffect(() => {
    if (previewId !== undefined) setActiveDrawer('none');
  }, [previewId, setActiveDrawer]);

  return (
    <TooltipProvider delayDuration={350}>
      <ReactFlowProvider key={previewId === undefined ? 'live' : `version:${previewId}`}>
        <BoardWorkspaceInner {...props} />
      </ReactFlowProvider>
    </TooltipProvider>
  );
}
