// 盤面（P06）・配線チェック（P09）・入出力（P15）・差分履歴（J6）を統合したアプリ外枠。
// 段階5（パーツ管理 UI・チャンネルマトリクス UI）および段階6（共有・設定画面）は含まない。
import type { OnInit } from '@xyflow/react';
import { Download, PanelLeft, RotateCcw, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  BoardWorkspace,
  type BoardDrawer,
  type PartFlowNode,
  type WireFlowEdge,
} from '@/board';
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
import {
  GuestStore,
  IndexedDbStore,
  LocalDiffHistoryStore,
  MemoryStore,
  createGuestCheckStorage,
  decodeSpaceFile,
  downloadConfluxFile,
  importSpaceToGuest,
  openGuestSpace,
  readFileBytes,
  type KeyValueStore,
  type Role,
  type SyncStatus,
} from '@/data';
import { PRESET_LABELS, buildPresetSeed, type PresetId } from '@/preview/presets';
import { wrapHandleWithRole } from '@/preview/roleOverrideHandle';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { SHELL } from '@/theme/dimensions';
import pkg from '../package.json';

type StorageKind = 'memory' | 'guest';
type ThemeMode = 'light' | 'dark';
type FlowInitInstance = Parameters<OnInit<PartFlowNode, WireFlowEdge>>[0];

interface SpaceSummary {
  readonly id: string;
  readonly name: string;
}

interface InitialOptions {
  readonly preset: PresetId;
  readonly role: Role;
  readonly theme: ThemeMode;
  readonly panel: BoardDrawer;
  readonly storage: StorageKind;
  readonly bench: boolean;
}

const VALID_PRESETS = new Set<PresetId>(['showcase', 'dense-300', 'sparse-300', 'fanout-300', 'empty']);
const VALID_ROLES = new Set<Role>(['owner', 'editor', 'viewer']);
const VALID_PANELS = new Set<BoardDrawer>(['none', 'checklist', 'timeline', 'diagnostics', 'history']);

function readInitialOptions(): InitialOptions {
  if (typeof window === 'undefined') {
    return { preset: 'showcase', role: 'owner', theme: 'light', panel: 'none', storage: 'memory', bench: false };
  }
  const params = new URLSearchParams(window.location.search);
  const presetParam = params.get('preset') as PresetId | null;
  const roleParam = params.get('role') as Role | null;
  const themeParam = params.get('theme');
  const panelParam = params.get('panel') as BoardDrawer | null;
  const storageParam = params.get('storage');

  return {
    preset: presetParam && VALID_PRESETS.has(presetParam) ? presetParam : 'showcase',
    role: roleParam && VALID_ROLES.has(roleParam) ? roleParam : 'owner',
    theme: themeParam === 'dark' ? 'dark' : 'light',
    panel: panelParam && VALID_PANELS.has(panelParam) ? panelParam : 'none',
    storage: storageParam === 'guest' ? 'guest' : 'memory',
    bench: params.has('bench'),
  };
}

const SYNC_STATUS_LABEL: Readonly<Record<SyncStatus, string>> = {
  saved: '保存済み',
  saving: '保存中',
  reconnecting: '再接続中',
  offline: 'オフライン',
  error: '保存エラー',
};

const ROLE_LABELS: Readonly<Record<Role, string>> = {
  owner: 'オーナー (変更可)',
  editor: '編集者 (変更可)',
  viewer: '閲覧者 (読み取り専用)',
};

export function App() {
  const initial = useMemo(() => readInitialOptions(), []);
  const [preset, setPreset] = useState<PresetId>(initial.preset);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);
  const [availableSpaces, setAvailableSpaces] = useState<readonly SpaceSummary[]>([]);
  const [role, setRole] = useState<Role>(initial.role);
  const [theme, setTheme] = useState<ThemeMode>(initial.theme);
  const [storageKind, setStorageKind] = useState<StorageKind>(initial.storage);
  const [seedGeneration, setSeedGeneration] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ioError, setIoError] = useState<string | null>(null);
  const [editNotice, setEditNotice] = useState<string | null>(null);
  const [exportingConflux, setExportingConflux] = useState(false);
  const [importingFile, setImportingFile] = useState(false);

  const sidebarOpen = useShellStore((s) => s.sidebarOpen);
  const toggleSidebar = useShellStore((s) => s.toggleSidebar);
  const saveStatus = useSpaceStore((s) => s.saveStatus);
  const currentSpaceId = useSpaceStore((s) => s.spaceId);
  const activeSpaceName = useSpaceStore((s) => s.content.name);
  const partsCount = useSpaceStore((s) => s.content.parts.size);
  const edgeCount = useBoardStore((s) => s.edges.length);

  const memoryKvRef = useRef<MemoryStore | null>(null);
  const idbKvRef = useRef<IndexedDbStore | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const benchInstanceRef = useRef<FlowInitInstance | null>(null);

  // ?bench 指定時は headless Chrome 計測用に操作口を公開し、終了時に片付ける。
  useEffect(() => {
    if (!initial.bench || typeof window === 'undefined') return;
    const api = {
      getInstance: () => benchInstanceRef.current,
      getBoardState: () => useBoardStore.getState(),
      getSpaceState: () => useSpaceStore.getState(),
    };
    (window as unknown as { __confluxBench?: typeof api }).__confluxBench = api;
    return () => {
      delete (window as unknown as { __confluxBench?: typeof api }).__confluxBench;
    };
  }, [initial.bench]);

  // URL ?sidebar=0 や ?panel=... を初回だけストアへ反映する。
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('sidebar') === '0') {
      useShellStore.setState({ sidebarOpen: false });
    }
    if (initial.panel !== 'none') {
      useBoardStore.getState().setActiveDrawer(initial.panel);
    }
  }, [initial.panel]);

  // テーマ切り替え時にトランジションが滲まないよう一瞬だけ抑止する。
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.classList.toggle('dark', theme === 'dark');
    const raf = requestAnimationFrame(() => {
      root.classList.remove('theme-switching');
    });
    return () => {
      cancelAnimationFrame(raf);
      root.classList.remove('theme-switching');
    };
  }, [theme]);

  useEffect(() => {
    let cancelled = false;

    const open = async () => {
      let kv: KeyValueStore;
      if (storageKind === 'guest' && typeof indexedDB !== 'undefined') {
        idbKvRef.current ??= new IndexedDbStore('conflux-phase4-preview');
        kv = idbKvRef.current;
      } else {
        memoryKvRef.current ??= new MemoryStore();
        kv = memoryKvRef.current;
      }

      const store = new GuestStore(kv);
      const data = await store.load();
      if (cancelled) return;
      setLoadError(null);
      const seed = buildPresetSeed(preset);
      const targetSpaceId = selectedSpaceId ?? seed.spaceId;

      const exists = data.spaces.some((s) => s.id === targetSpaceId);
      if (!exists && targetSpaceId === seed.spaceId) {
        await store.saveAll({
          id: seed.spaceId,
          name: seed.name,
          parts: new Map(seed.parts.map((p) => [p.id, p])),
          memos: seed.memos,
          trash: [],
          checks: seed.checks,
        });
      }

      const refreshed = await store.load();
      if (cancelled) return;
      setAvailableSpaces(refreshed.spaces.map((s) => ({ id: s.id, name: s.name })));

      const rawHandle = openGuestSpace(store, targetSpaceId, {
        createIfMissing: targetSpaceId === seed.spaceId,
        defaultName: targetSpaceId === seed.spaceId ? seed.name : undefined,
      });
      const handle = wrapHandleWithRole(rawHandle, role);
      const historyStorage = new LocalDiffHistoryStore(kv);

      await useSpaceStore.getState().openSession(handle, {
        queuePolicy: { delayMs: 0 },
        historyStorage,
      });
      if (cancelled) return;

      const checkStorage = createGuestCheckStorage(store, targetSpaceId);
      await useChecklistStore.getState().openChecklist(targetSpaceId, checkStorage, {
        canEdit: () => useSpaceStore.getState().canEdit,
        policy: { delayMs: 300, maxWaitMs: 1000 },
      });
    };

    void open().catch((err) => {
      if (cancelled) return;
      setLoadError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      cancelled = true;
      useChecklistStore.getState().closeChecklist();
      useSpaceStore.getState().closeSession();
    };
  }, [preset, role, storageKind, seedGeneration, selectedSpaceId]);

  const handleResetPreset = async () => {
    const seed = buildPresetSeed(preset);
    const kv =
      storageKind === 'guest' && typeof indexedDB !== 'undefined'
        ? idbKvRef.current
        : memoryKvRef.current;
    if (kv) {
      const store = new GuestStore(kv);
      await store.load();
      await store.removeSpace(seed.spaceId);
    }
    setSelectedSpaceId(null);
    setSeedGeneration((n) => n + 1);
  };

  const handleExportConflux = async () => {
    setExportingConflux(true);
    setIoError(null);
    try {
      await downloadConfluxFile(useSpaceStore.getState().content);
    } catch (err) {
      setIoError(err instanceof Error ? err.message : 'スペースの書き出しに失敗しました。');
    } finally {
      setExportingConflux(false);
    }
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportingFile(true);
    setIoError(null);
    try {
      const bytes = await readFileBytes(file);
      const parsed = await decodeSpaceFile(bytes);
      if (!parsed.ok) {
        setIoError(parsed.errors.join(' / '));
        return;
      }

      const kv =
        storageKind === 'guest' && typeof indexedDB !== 'undefined'
          ? (idbKvRef.current ??= new IndexedDbStore('conflux-phase4-preview'))
          : (memoryKvRef.current ??= new MemoryStore());
      const store = new GuestStore(kv);
      const newSpaceId = await importSpaceToGuest(store, parsed.space);
      const reloaded = await store.load();
      setAvailableSpaces(reloaded.spaces.map((s) => ({ id: s.id, name: s.name })));
      setSelectedSpaceId(newSpaceId);
      setEditNotice(`新しいスペース「${parsed.space.name}」を追加しました（開いていたスペースは保持されています）`);
    } catch (err) {
      setIoError(err instanceof Error ? err.message : 'スペースの読み込みに失敗しました。');
    } finally {
      setImportingFile(false);
    }
  };

  const handleBoardInit: OnInit<PartFlowNode, WireFlowEdge> | undefined = initial.bench
    ? (instance) => {
        benchInstanceRef.current = instance;
      }
    : undefined;

  const activeSelectSpaceId = selectedSpaceId ?? currentSpaceId ?? buildPresetSeed(preset).spaceId;

  return (
    <div className="flex h-dvh flex-col">
      <header
        className="flex shrink-0 items-center justify-between gap-3 border-b bg-board-chrome px-4"
        style={{ height: SHELL.headerHeight }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label={sidebarOpen ? 'サイドバーを閉じる' : 'サイドバーを開く'}
            aria-expanded={sidebarOpen}
            aria-controls="sidebar"
            onClick={toggleSidebar}
          >
            <PanelLeft />
          </Button>
          <h1 className="text-base font-semibold tracking-tight">Conflux</h1>
          <Badge variant="outline" className="rounded-[4px] font-mono text-[11px] tabular-nums">
            v{pkg.version}
          </Badge>
          {activeSpaceName && (
            <span className="hidden truncate text-xs text-muted-foreground sm:inline">
              {activeSpaceName}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
          <span className="hidden font-mono tabular-nums sm:inline">
            {partsCount} パーツ / {edgeCount} 本
          </span>
          <Badge variant={saveStatus === 'error' ? 'danger' : 'secondary'}>
            {SYNC_STATUS_LABEL[saveStatus]}
          </Badge>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <aside
            id="sidebar"
            aria-label="サイドバー"
            className="flex shrink-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r bg-board-chrome/70 p-4"
            style={{ width: SHELL.sidebarWidth }}
          >
            <div className="flex flex-col gap-1.5">
              <label htmlFor="preview-preset" className="text-xs font-medium text-foreground">
                確認用回路
              </label>
              <Select
                value={preset}
                onValueChange={(v) => {
                  setPreset(v as PresetId);
                  setSelectedSpaceId(null);
                }}
              >
                <SelectTrigger id="preview-preset" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(PRESET_LABELS) as PresetId[]).map((id) => (
                    <SelectItem key={id} value={id}>
                      {PRESET_LABELS[id]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {availableSpaces.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="space-switcher" className="text-xs font-medium text-foreground">
                  スペース切替
                </label>
                <Select value={activeSelectSpaceId} onValueChange={(v) => setSelectedSpaceId(v)}>
                  <SelectTrigger id="space-switcher" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableSpaces.map((sp) => (
                      <SelectItem key={sp.id} value={sp.id}>
                        {sp.id === currentSpaceId && activeSpaceName ? activeSpaceName : sp.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">スペース入出力</span>
              <div className="flex flex-col gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full justify-start"
                  disabled={exportingConflux || !currentSpaceId}
                  onClick={() => void handleExportConflux()}
                >
                  <Download />
                  {exportingConflux ? '書き出し中...' : '書き出し (.conflux)'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full justify-start"
                  disabled={importingFile}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload />
                  {importingFile ? '読み込み中...' : '読み込み (.conflux / .json)'}
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".conflux,.json,application/json"
                  aria-label="スペースファイルを選択"
                  className="sr-only"
                  onChange={(e) => void handleImportFile(e)}
                />
              </div>
            </div>

            <Separator />

            <div className="flex flex-col gap-1.5">
              <label htmlFor="preview-role" className="text-xs font-medium text-foreground">
                権限
              </label>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger id="preview-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">外観テーマ</span>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant={theme === 'light' ? 'default' : 'outline'}
                  onClick={() => setTheme('light')}
                >
                  ライト
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={theme === 'dark' ? 'default' : 'outline'}
                  onClick={() => setTheme('dark')}
                >
                  ダーク
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="preview-storage" className="text-xs font-medium text-foreground">
                保存先
              </label>
              <Select
                value={storageKind}
                onValueChange={(v) => {
                  setStorageKind(v as StorageKind);
                  setSelectedSpaceId(null);
                }}
              >
                <SelectTrigger id="preview-storage" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="memory">メモリ (都度初期化)</SelectItem>
                  <SelectItem value="guest">IndexedDB (端末保存)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="mt-auto flex flex-col gap-3">
              <Separator />
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="w-full"
                onClick={() => void handleResetPreset()}
              >
                <RotateCcw />
                回路を初期状態に戻す
              </Button>
            </div>
          </aside>
        )}

        <main className="relative flex min-w-0 flex-1 flex-col">
          {loadError && (
            <div
              role="alert"
              className="border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
            >
              スペースの読み込みに失敗しました: {loadError}
            </div>
          )}
          {ioError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
            >
              <span>入出力エラー: {ioError}</span>
              <button type="button" onClick={() => setIoError(null)} className="shrink-0 underline">
                閉じる
              </button>
            </div>
          )}
          {editNotice && (
            <div
              role="status"
              className="flex items-center justify-between border-b bg-board-info-subtle px-4 py-1.5 text-xs text-board-info"
            >
              <span>{editNotice}</span>
              <button type="button" onClick={() => setEditNotice(null)} className="underline">
                閉じる
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1">
            <BoardWorkspace
              theme={theme}
              onInit={handleBoardInit}
              onEditPart={(partId) => {
                const name = useSpaceStore.getState().content.parts.get(partId)?.name ?? partId;
                setEditNotice(`パーツ編集 UI は段階5別タスクで実装予定です（対象: ${name}）`);
              }}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
