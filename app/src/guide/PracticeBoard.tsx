import type { OnInit } from '@xyflow/react';
import { useEffect, useRef, useState } from 'react';
import { BoardWorkspace, type PartFlowNode, type WireFlowEdge } from '@/board';
import { createGuestCheckStorage, GuestStore, keyBetween, MemoryStore, openGuestSpace } from '@/data';
import { ConnectType, createPart, CubeType, type Part } from '@/domain';
import { useCompactLayout } from '@/shell/useCompactLayout';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import './practiceBoard.css';

const spaceId = 'guide-practice';
const switchId = 'guide-switch';
const displayId = 'guide-display';

async function seedPracticeBoard() {
  const switchOrder = keyBetween(null, null);
  const displayOrder = keyBetween(switchOrder, null);
  const button = createPart({
    id: switchId, spaceId, name: 'スイッチ', cubeType: CubeType.footSwitch, order: switchOrder, x: 0, y: 0,
  });
  const display = createPart({
    id: displayId, spaceId, name: '表示パーツ', cubeType: CubeType.commonOther, order: displayOrder, x: 40, y: 200,
  });
  const store = new GuestStore(new MemoryStore());
  await store.load();
  await store.saveAll({
    id: spaceId,
    name: 'ガイドツアーのサンプル回路',
    parts: new Map<string, Part>([
      [button.id, { ...button, connects: { send: { type: ConnectType.sendOn, channel: 1, label: '', order: switchOrder } } }],
      [display.id, { ...display, isVisible: false, connects: { receive: { type: ConnectType.show, channel: 1, label: '', order: switchOrder } } }],
    ]),
    checks: {},
    memos: {},
    trash: [],
  });
  return store;
}

export function PracticeBoard({ theme }: { readonly theme: 'light' | 'dark' }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const compact = useCompactLayout();
  const flow = useRef<Parameters<OnInit<PartFlowNode, WireFlowEdge>>[0]>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    let disposed = false;
    // この文書には練習専用のストアとメモリ上の保存先だけを開く。
    useBoardStore.setState({ persistPreferences: false, activeDrawer: 'none' });
    const open = async () => {
      const store = await seedPracticeBoard();
      if (disposed) return;
      await useSpaceStore.getState().openSession(openGuestSpace(store, spaceId));
      if (disposed) return;
      await useChecklistStore.getState().openChecklist(spaceId, createGuestCheckStorage(store, spaceId), {
        canEdit: () => useSpaceStore.getState().canEdit,
      });
      if (!disposed) setStatus('ready');
    };
    void open().catch(() => { if (!disposed) setStatus('failed'); });
    return () => {
      disposed = true;
      useChecklistStore.getState().closeChecklist();
      useSpaceStore.getState().closeSession();
    };
  }, []);

  useEffect(() => {
    if (status !== 'ready') return;
    const root = document.documentElement;
    let previous = root.dataset.guideTarget;
    let pendingFrame = 0;
    const revealTarget = () => {
      const target = root.dataset.guideTarget;
      if (target !== previous) {
        previous = target;
        const board = useBoardStore.getState();
        board.setActiveDrawer('none');
        if (board.sim.isSimulationMode && (target === 'add-part' || target === 'connect-parts')) {
          board.toggleSimulation();
        }
      }
      if (target) {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = requestAnimationFrame(() => {
          if (target === 'connect-parts' || target === 'start-simulation') {
            void flow.current?.fitView({
              nodes: [{ id: switchId }, { id: displayId }],
              padding: 0.15,
              maxZoom: 1.2,
            });
          }
          document.querySelector(`button[data-tour="${CSS.escape(target)}"]`)
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
      }
    };
    const observer = new MutationObserver(revealTarget);
    observer.observe(root, { attributes: true, attributeFilter: ['data-guide-target'] });
    revealTarget();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(pendingFrame);
    };
  }, [compact, status]);

  if (status === 'failed') return <p role="alert" className="p-4">練習盤面を開けませんでした。</p>;
  if (status === 'loading') return <p role="status" className="p-4">練習盤面を読み込み中…</p>;
  return (
    <main className="h-dvh">
      <BoardWorkspace theme={theme} onInit={(instance) => { flow.current = instance; }} />
    </main>
  );
}
