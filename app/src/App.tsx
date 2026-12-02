// 段階0〜6を統合したアプリ外枠。
// 共有（P14）・認証（P12・J1〜J4）・設定（P16）・CH一括変更（論点2）・盤面（P06）・配線チェック（P09）・入出力（P15）・差分履歴（J6）を結ぶ。
import type { OnInit } from '@xyflow/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AuthDialog, LoginMigrationDialog } from '@/auth';
import {
  FirebaseAppBackend,
  LocalPreviewBackend,
  hasPreviewControls,
  type AppBackend,
  type OpenedSpaceContext,
} from '@/backend';
import { EditorTour } from '@/guide/EditorTour';
import { EditorTourIntroDialog } from '@/guide/EditorTourIntroDialog';
import { hasSeenEditorTour, recordEditorTourSeen } from '@/guide/editorTour';
import { useOwnerPreview } from '@/backend/useOwnerPreview';
import {
  BoardWorkspace,
  type DuplicateVersion,
  type PartFlowNode,
  type WireFlowEdge,
} from '@/board';
import {
  assertCanCreateCloudSpace,
  canCreateCloudSpace,
  decodeSpaceFile,
  downloadSpaceFile,
  loadLocalUserPreferences,
  readFileBytes,
  resolveFirebaseConfig,
  resolveThemeMode,
  saveLocalUserPreferences,
  watchSystemTheme,
  type AuthState,
  type LoginPlan,
  type MigrationResult,
  type Role,
  type SpaceExportExtension,
  type SpaceSource,
  type SpaceSession,
  type ThemePreference,
} from '@/data';
import { type PresetId } from '@/preview/presets';
import {
  clearInviteFromHistory,
  parseInviteFromLocation,
  readAppLaunchOptions,
  resolveAppBaseUrl,
  type InviteParams,
  type StorageKind,
} from '@/routing';
import { EditorSettings } from '@/settings/EditorSettings';
import { SiteHeader } from '@/shell/SiteHeader';
import { SiteFooter } from '@/shell/SiteFooter';
import { InviteJoinView, ShareSpaceDialog } from '@/sharing';
import { AppSidebar, EditorToolbar } from '@/shell';
import { useCompactLayout } from '@/shell/useCompactLayout';
import { CreateSpaceDialog } from '@/spaces';
import { SpaceListFeedback, type SpaceListStatus } from '@/spaces/SpaceListFeedback';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useBoardStore } from '@/stores/useBoardStore';
import { useChecklistStore } from '@/stores/useChecklistStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { recordTelemetryEvent } from '@/telemetry/browser';

type FlowInitInstance = Parameters<OnInit<PartFlowNode, WireFlowEdge>>[0];

export interface AppProps {
  /** テストや埋め込み用に差し替えるバックエンド。未指定時は設定から自動解決する。 */
  readonly backend?: AppBackend;
  readonly onOwnerPreviewChange?: (active: boolean) => void;
}

export function App({ backend: injectedBackend, onOwnerPreviewChange }: AppProps = {}) {
  const launch = useMemo(() => readAppLaunchOptions(), []);
  const [ownedBackend] = useState<AppBackend>(() => {
    if (injectedBackend) return injectedBackend;
    const resolved = resolveFirebaseConfig(launch.backend);
    if (resolved) return new FirebaseAppBackend(resolved);
    return new LocalPreviewBackend({
      initialAuth: launch.auth ?? 'guest',
      initialRole: launch.role,
      initialStorage: launch.storage,
    });
  });
  const normalBackend = injectedBackend ?? ownedBackend;
  const [tourPhase, setTourPhase] = useState<'closed' | 'intro' | 'running'>(() =>
    launch.dialog === 'none'
      && !parseInviteFromLocation(window.location, resolveAppBaseUrl())
      && !hasSeenEditorTour()
      ? 'intro'
      : 'closed',
  );
  const editor = useRef<HTMLDivElement>(null);
  const { previewBackend, onChange } = useOwnerPreview(normalBackend);
  const tourRunning = tourPhase === 'running';
  const tourActive = tourPhase !== 'closed';

  const focusTourReturn = () => {
    requestAnimationFrame(() => editor.current?.querySelector<HTMLElement>('[data-tour-return]')?.focus());
  };

  const skipTourIntro = () => {
    recordEditorTourSeen();
    setTourPhase('closed');
    focusTourReturn();
  };

  useEffect(() => {
    if (injectedBackend) return;
    return () => {
      void ownedBackend.dispose();
    };
  }, [injectedBackend, ownedBackend]);

  useLayoutEffect(() => {
    onOwnerPreviewChange?.(Boolean(previewBackend));
  }, [onOwnerPreviewChange, previewBackend]);

  return (
    <>
      <div ref={editor} className="contents" inert={tourRunning}>
        <EditorWorkspace
          key={previewBackend ? 'owner-preview' : 'default'}
          backend={previewBackend ?? normalBackend}
          launch={launch}
          ownerPreview={Boolean(previewBackend)}
          onChangeOwnerPreview={onChange && ((enabled) => {
            if (enabled) onOwnerPreviewChange?.(true);
            onChange(enabled);
          })}
          onStartTour={() => setTourPhase('intro')}
          tourOpen={tourActive}
        />
      </div>
      <EditorTourIntroDialog
        open={tourPhase === 'intro'}
        onStart={() => setTourPhase('running')}
        onSkip={skipTourIntro}
      />
      {tourRunning && (
        <EditorTour
          theme={document.documentElement.classList.contains('dark') ? 'dark' : resolveThemeMode(loadLocalUserPreferences().theme)}
          onClose={() => {
            setTourPhase('closed');
            focusTourReturn();
          }}
        />
      )}
    </>
  );
}

function EditorWorkspace({ backend, launch, ownerPreview, onChangeOwnerPreview, onStartTour, tourOpen }: {
  readonly backend: AppBackend;
  readonly launch: ReturnType<typeof readAppLaunchOptions>;
  readonly ownerPreview: boolean;
  readonly onChangeOwnerPreview?: (enabled: boolean) => void;
  readonly onStartTour: () => void;
  readonly tourOpen: boolean;
}) {
  const baseUrl = useMemo(() => resolveAppBaseUrl(), []);
  const previewControls = (import.meta.env.CONFLUX_PREVIEW || ownerPreview) && hasPreviewControls(backend)
    ? backend
    : null;

  const [auth, setAuth] = useState<AuthState>(() => backend.getAuth());
  const [preset, setPreset] = useState<PresetId>(launch.preset);
  const [previewRole, setPreviewRole] = useState<Role>(
    launch.role ?? (auth.kind === 'anonymous' ? 'editor' : 'owner'),
  );
  const [storageKind, setStorageKind] = useState<StorageKind>(launch.storage);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);
  // 保存先は backend が保持する認証状態によって変わる。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const personalTemplates = useMemo(() => backend.personalTemplates(), [backend, auth]);
  const [openedTemplates, setOpenedTemplates] = useState<{
    session: SpaceSession;
    storage: OpenedSpaceContext['sharedTemplates'];
  } | null>(null);
  const activeSession = useSpaceStore((state) => state.session);
  const sharedTemplates = openedTemplates?.session === activeSession ? openedTemplates.storage : null;
  const [activeSource, setActiveSource] = useState<SpaceSource | null>(null);
  const [sessionNonce, setSessionNonce] = useState(0);
  const [inviteParams, setInviteParams] = useState<InviteParams | null>(() =>
    !ownerPreview && typeof window !== 'undefined' ? parseInviteFromLocation(window.location, baseUrl) : null,
  );

  const [spaceListRequest, setSpaceListRequest] = useState<{
    backend: AppBackend;
    auth: AuthState;
    status: Exclude<SpaceListStatus, 'idle'>;
  } | null>(null);
  const spaceListStatus = spaceListRequest?.backend === backend && spaceListRequest.auth === auth
    ? spaceListRequest.status
    : 'idle';

  const [loadError, setLoadError] = useState<string | null>(null);
  const [ioError, setIoError] = useState<string | null>(null);
  const [editNotice, setEditNotice] = useState<string | null>(null);
  const [exportingExtension, setExportingExtension] = useState<SpaceExportExtension | null>(null);
  const [importingFile, setImportingFile] = useState(false);
  const [migrationPlan, setMigrationPlan] = useState<LoginPlan | null>(null);

  const compact = useCompactLayout();
  const [fullscreenSession, setFullscreenSession] = useState<SpaceSession | null>(null);
  if (fullscreenSession && (!compact || fullscreenSession !== activeSession || inviteParams)) {
    setFullscreenSession(null);
  }
  const boardFullscreen = compact && fullscreenSession !== null && fullscreenSession === activeSession;
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const desktopSidebarOpen = useShellStore((s) => s.sidebarOpen);
  const toggleDesktopSidebar = useShellStore((s) => s.toggleSidebar);
  const sidebarOpen = compact ? mobileSidebarOpen : desktopSidebarOpen;
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const themeRevision = useRef(0);

  const closeMobileSidebar = () => {
    setMobileSidebarOpen(false);
    sidebarToggleRef.current?.focus();
  };
  const themePreference = useShellStore((s) => s.themePreference);
  const activeDialog = useShellStore((s) => s.activeDialog);
  const setThemePreference = useShellStore((s) => s.setThemePreference);
  const setActiveDialog = useShellStore((s) => s.setActiveDialog);

  const spaces = useSpaceStore((s) => s.spaces);
  const currentSpaceId = useSpaceStore((s) => s.spaceId);
  const currentRole = useSpaceStore((s) => s.role);
  const activeSpaceName = useSpaceStore((s) => s.content.name);
  const malformedParts = useSpaceStore((s) => s.malformedParts);
  const syncError = useSpaceStore((s) => s.lastError);
  const clearSyncError = useSpaceStore((s) => s.clearError);

  const benchInstanceRef = useRef<FlowInitInstance | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveThemeMode(launch.theme ?? loadLocalUserPreferences().theme),
  );

  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      useChecklistStore.getState().closeChecklist();
      useSpaceStore.getState().closeSession();
      useSpaceStore.getState().setSpaces([]);
    };
  }, []);

  useLayoutEffect(() => {
    if (!ownerPreview) return;
    const { snapToGrid, orthogonal, showMinimap, activeDrawer, persistPreferences, propagationRoundMs } = useBoardStore.getState();
    useBoardStore.setState({ persistPreferences: false });
    const { sidebarOpen } = useShellStore.getState();
    return () => {
      useBoardStore.getState().setPropagationRoundMs(propagationRoundMs, false);
      useBoardStore.setState({ snapToGrid, orthogonal, showMinimap, activeDrawer, persistPreferences });
      useShellStore.setState({ sidebarOpen });
    };
  }, [ownerPreview]);

  // 起動オプション（?sidebar=0 / ?panel=... / ?theme=...）を初回描画前にストアへ反映する。
  useLayoutEffect(() => {
    const localPrefs = loadLocalUserPreferences();
    if (!launch.sidebarOpen) {
      useShellStore.setState({ sidebarOpen: false });
    }
    if (launch.panel !== 'none') {
      useBoardStore.getState().setActiveDrawer(launch.panel);
    }
    if (launch.theme) {
      useShellStore.getState().setThemePreference(launch.theme);
    } else {
      useShellStore.getState().setThemePreference(localPrefs.theme);
    }
    if (launch.dialog === 'none') {
      useShellStore.getState().setActiveDialog('none');
    }
  }, [launch.sidebarOpen, launch.panel, launch.theme, launch.dialog]);

  // ?bench 指定時は headless Chrome 計測用に操作口を公開し、終了時に片付ける。
  useEffect(() => {
    if (!import.meta.env.CONFLUX_PREVIEW || !launch.bench || typeof window === 'undefined') return;
    const api = {
      getInstance: () => benchInstanceRef.current,
      getBoardState: () => useBoardStore.getState(),
      getSpaceState: () => useSpaceStore.getState(),
    };
    (window as unknown as { __confluxBench?: typeof api }).__confluxBench = api;
    return () => {
      delete (window as unknown as { __confluxBench?: typeof api }).__confluxBench;
    };
  }, [launch.bench]);

  // 外観テーマを解決して <html class="dark"> へ反映し、システム追従時は変更も監視する。
  useLayoutEffect(() => {
    const currentTheme = useShellStore.getState().themePreference;
    const apply = () => {
      const nextMode = resolveThemeMode(currentTheme);
      setResolvedTheme(nextMode);
      if (typeof document === 'undefined') return;
      const root = document.documentElement;
      root.classList.add('theme-switching');
      root.classList.toggle('dark', nextMode === 'dark');
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    };

    apply();

    if (currentTheme === 'system') return watchSystemTheme(apply);
  }, [themePreference]);

  const checkMigrationAfterAuth = useCallback(
    async (nextAuth: AuthState) => {
      if (!canCreateCloudSpace(nextAuth)) return;
      try {
        const plan = await backend.planLoginMigration();
        if (mounted.current && (plan.candidates.length > 0 || (plan.templates?.length ?? 0) > 0)) {
          setMigrationPlan(plan);
          setActiveDialog('migration');
        }
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'ローカルデータの取り込み確認に失敗しました（端末内データは保持されています）。',
        );
      }
    },
    [backend, setActiveDialog],
  );

  // 認証状態の購読とリダイレクトログイン結果の確認。
  useEffect(() => {
    let cancelled = false;
    let previous = backend.getAuth();
    const updateAuth = (next: AuthState) => {
      if (!mounted.current) return;
      const becameCloud = previous.kind === 'email' && !previous.emailVerified &&
        next.kind === 'email' && next.emailVerified && previous.uid === next.uid;
      previous = next;
      if (becameCloud) void checkMigrationAfterAuth(next);
      setAuth(next);
      useSpaceStore.getState().setAuth(next);
      if ((import.meta.env.CONFLUX_PREVIEW || ownerPreview) && next.kind === 'anonymous') {
        setPreviewRole((cur) => (cur === 'owner' ? 'editor' : cur));
      }
      setSessionNonce((n) => n + 1);
    };
    const unsub = backend.subscribeAuth(updateAuth);
    useSpaceStore.getState().setAuth(backend.getAuth());

    void backend
      .checkRedirectResult()
      .then(async (redirected) => {
        if (!cancelled && redirected) {
          recordTelemetryEvent('auth_login_google');
          setAuth(redirected);
          useSpaceStore.getState().setAuth(redirected);
          await checkMigrationAfterAuth(redirected);
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Google ログイン結果の取得に失敗しました。');
      });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [backend, checkMigrationAfterAuth, ownerPreview]);

  const authUid = auth.kind === 'guest' ? '' : auth.uid;

  // ログイン済みの場合、個人設定（users/{uid}）を反映する。
  useEffect(() => {
    if (authUid === '') return;
    let cancelled = false;
    const revision = themeRevision.current;
    void backend.loadUserPreferences().then((remote) => {
      if (cancelled || !remote) return;
      const local = loadLocalUserPreferences();
      if (remote.theme && !launch.theme && !local.catalogThemeOverride && themeRevision.current === revision) {
        setThemePreference(remote.theme);
        if (!ownerPreview) saveLocalUserPreferences({ ...local, theme: remote.theme });
      }
      if (remote.board) {
        const boardStore = useBoardStore.getState();
        boardStore.setPreference('snapToGrid', remote.board.snapToGrid);
        boardStore.setPreference('orthogonal', remote.board.orthogonal);
        boardStore.setPreference('showMinimap', remote.board.showMinimap);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authUid, backend, launch.theme, ownerPreview, setThemePreference]);

  useEffect(() => {
    if (ownerPreview || launch.theme) return;
    const restoreCatalogTheme = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      const local = loadLocalUserPreferences();
      if (local.catalogThemeOverride) setThemePreference(local.theme);
    };
    window.addEventListener('pageshow', restoreCatalogTheme);
    return () => window.removeEventListener('pageshow', restoreCatalogTheme);
  }, [launch.theme, ownerPreview, setThemePreference]);

  // 起動時 ?dialog=... の解決。
  useEffect(() => {
    if (!import.meta.env.CONFLUX_PREVIEW || launch.dialog === 'none') return;
    if (launch.dialog === 'migration') {
      let cancelled = false;
      const run = async () => {
        if (import.meta.env.CONFLUX_PREVIEW && hasPreviewControls(backend)) {
          if (backend.getAuth().kind !== 'google') {
            backend.setPreviewAuthKind('google');
          }
          await backend.seedMigrationPreviewSample();
        }
        if (canCreateCloudSpace(backend.getAuth())) {
          const plan = await backend.planLoginMigration();
          if (!cancelled) {
            setMigrationPlan(plan);
            setActiveDialog('migration');
          }
        }
      };
      void run().catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
      return () => {
        cancelled = true;
      };
    }
    setActiveDialog(launch.dialog);
  }, [backend, launch.dialog, setActiveDialog]);

  // スペース一覧の取得とアクティブスペースのセッション開始。
  useEffect(() => {
    if (inviteParams) return;
    let cancelled = false;

    const open = async () => {
      setLoadError(null);

      setSpaceListRequest((previous) =>
        previous?.backend === backend && previous.auth === auth && previous.status === 'ready'
          ? previous
          : { backend, auth, status: 'loading' },
      );
      let fallbackSeedId: string | null = null;
      let list: Awaited<ReturnType<AppBackend['listSpaces']>>;
      try {
        if (previewControls) {
          fallbackSeedId = await previewControls.ensurePresetSeed(preset);
          if (cancelled) return;
        }

        list = await backend.listSpaces();
      } catch {
        if (!cancelled) setSpaceListRequest({ backend, auth, status: 'failed' });
        return;
      }
      if (cancelled) return;
      useSpaceStore.getState().setSpaces(list);
      setSpaceListRequest({ backend, auth, status: 'ready' });

      const targetId =
        selectedSpaceId && list.some((s) => s.id === selectedSpaceId)
          ? selectedSpaceId
          : (fallbackSeedId && list.some((s) => s.id === fallbackSeedId)
              ? fallbackSeedId
              : (list[0]?.id ?? null));

      if (!targetId) {
        useChecklistStore.getState().closeChecklist();
        useSpaceStore.getState().closeSession();
        setActiveSource(null);
        return;
      }

      const ctx = await backend.openSpace(targetId, {
        createIfMissing: targetId === fallbackSeedId,
      });
      if (cancelled) return;

      setActiveSource(ctx.source);
      const session = await useSpaceStore.getState().openSession(ctx.handle, {
        ...(previewControls ? { queuePolicy: { delayMs: 0 } } : {}),
        historyStorage: ctx.historyStorage,
        versions: ctx.versions,
      });
      if (cancelled) return;

      setOpenedTemplates({ session, storage: ctx.sharedTemplates });
      await useChecklistStore.getState().openChecklist(targetId, ctx.checkStorage, {
        canEdit: () => useSpaceStore.getState().canEdit,
        policy: { delayMs: previewControls ? 0 : 300, maxWaitMs: 1000 },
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
  }, [backend, auth, preset, previewRole, storageKind, selectedSpaceId, sessionNonce, inviteParams, previewControls]);

  const handleChangeThemePreference = useCallback(
    (pref: ThemePreference) => {
      themeRevision.current += 1;
      setThemePreference(pref);
      const b = useBoardStore.getState();
      const prefs = {
        theme: pref,
        board: {
          snapToGrid: b.snapToGrid,
          orthogonal: b.orthogonal,
          showMinimap: b.showMinimap,
        },
      };
      const { catalogFuzzySearch } = loadLocalUserPreferences();
      if (!ownerPreview) saveLocalUserPreferences({ ...prefs, catalogFuzzySearch });
      if (auth.kind !== 'guest') {
        void backend.saveUserPreferences(prefs);
      }
    },
    [auth.kind, backend, ownerPreview, setThemePreference],
  );

  const handleChangePreset = (nextPreset: PresetId) => {
    setPreset(nextPreset);
    setSelectedSpaceId(null);
  };

  const handleChangePreviewRole = (nextRole: Role) => {
    previewControls?.setPreviewRoleOverride(nextRole);
    setPreviewRole(nextRole);
  };

  const handleChangeStorageKind = (nextStorage: StorageKind) => {
    previewControls?.setStorageKind(nextStorage);
    setStorageKind(nextStorage);
    setSelectedSpaceId(null);
  };

  const handleResetPreset = async () => {
    if (!hasPreviewControls(backend)) return;
    await backend.resetPresetSeed(preset);
    setSelectedSpaceId(null);
    setSessionNonce((n) => n + 1);
  };

  const handleExportSpace = async (extension: SpaceExportExtension) => {
    setExportingExtension(extension);
    setIoError(null);
    try {
      const templates = sharedTemplates ? await sharedTemplates.list() : [];
      await downloadSpaceFile(useSpaceStore.getState().content, extension, { templates });
      recordTelemetryEvent(extension === '.conflux' ? 'export_conflux' : 'export_json');
    } catch (err) {
      setIoError(err instanceof Error ? err.message : 'スペースの書き出しに失敗しました。');
    } finally {
      setExportingExtension(null);
    }
  };

  const handleDuplicateVersion: DuplicateVersion = async ({ id, content }) => {
    const source = useSpaceStore.getState().session;
    const creator = backend.getAuth();
    assertCanCreateCloudSpace(creator);
    const newSpaceId = await backend.importSpace({
      id,
      name: content.name,
      parts: [...content.parts.values()].map((part) => ({ ...part, spaceId: id })),
      memos: content.memos,
    });
    const list = await backend.listSpaces();
    const currentAuth = backend.getAuth();
    if (!mounted.current || !canCreateCloudSpace(currentAuth) || currentAuth.uid !== creator.uid ||
      useSpaceStore.getState().session !== source) return;
    useSpaceStore.getState().setSpaces(list);
    setSelectedSpaceId(newSpaceId);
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
      if (!mounted.current) return;
      if (!parsed.ok) {
        setIoError(parsed.errors.join(' / '));
        return;
      }

      const newSpaceId = await backend.importSpace(parsed.space);
      recordTelemetryEvent('import_space');
      const list = await backend.listSpaces();
      if (!mounted.current) return;
      useSpaceStore.getState().setSpaces(list);
      setSelectedSpaceId(newSpaceId);
      setEditNotice(
        `新しいスペース「${parsed.space.name}」を追加しました（開いていたスペースは保持されています）`,
      );
    } catch (err) {
      setIoError(err instanceof Error ? err.message : 'スペースの読み込みに失敗しました。');
    } finally {
      setImportingFile(false);
    }
  };

  const refreshSpaceList = () => {
    void backend.listSpaces().then(
      (list) => {
        if (!mounted.current) return;
        useSpaceStore.getState().setSpaces(list);
        setSpaceListRequest({ backend, auth, status: 'ready' });
      },
      () => setSpaceListRequest({ backend, auth, status: 'failed' }),
    );
  };

  const handleSpaceCreated = async (newSpaceId: string) => {
    const list = await backend.listSpaces();
    if (!mounted.current) return;
    useSpaceStore.getState().setSpaces(list);
    setSelectedSpaceId(newSpaceId);
    setSessionNonce((n) => n + 1);
  };

  const handleSpaceRemovedOrLeft = async (removedId: string) => {
    const list = await backend.listSpaces();
    if (!mounted.current) return;
    useSpaceStore.getState().setSpaces(list);
    if (selectedSpaceId === removedId || currentSpaceId === removedId) {
      setSelectedSpaceId(list[0]?.id ?? null);
    }
    setSessionNonce((n) => n + 1);
  };

  const handleMigrationCompleted = async (result: MigrationResult) => {
    const list = await backend.listSpaces();
    if (!mounted.current) return;
    useSpaceStore.getState().setSpaces(list);
    const firstImported = result.imported[0] ?? result.alreadyImported[0];
    if (firstImported) {
      setSelectedSpaceId(firstImported);
    }
    setSessionNonce((n) => n + 1);
    setEditNotice(
      `ローカルデータの整理を完了しました（スペースの取り込み: ${result.imported.length} 件 / コピー維持: ${result.keptLocal.length} 件 / 見送り: ${result.skippedLocal.length} 件）`,
    );
  };

  const handlePreviewMigration = async () => {
    if (!hasPreviewControls(backend)) return;
    backend.setPreviewAuthKind('google');
    await backend.seedMigrationPreviewSample();
    const plan = await backend.planLoginMigration();
    if (!mounted.current) return;
    setMigrationPlan(plan);
    setActiveDialog('migration');
  };

  const handlePreviewInvite = () => {
    setInviteParams({
      spaceId: currentSpaceId ?? 'preview-showcase',
      token: 'demo-invite-editor',
      role: 'editor',
    });
  };

  const handleBoardInit: OnInit<PartFlowNode, WireFlowEdge> | undefined = import.meta.env.CONFLUX_PREVIEW && launch.bench
    ? (instance) => {
        benchInstanceRef.current = instance;
      }
    : undefined;

  const header = (
    <SiteHeader
      current=""
      sendReport={backend.sendReport}
      showTelemetryNotice={!tourOpen && !ownerPreview && !inviteParams && hasSeenEditorTour()}
      settings={{
        open: activeDialog === 'settings',
        onOpenChange: (open) => setActiveDialog(open ? 'settings' : 'none'),
        children: (
          <EditorSettings
            backend={backend}
            auth={auth}
            themePreference={themePreference}
            ownerPreview={ownerPreview}
            onChangeOwnerPreview={onChangeOwnerPreview}
            onStartTour={() => {
              setActiveDialog('none');
              onStartTour();
            }}
          />
        ),
        themePreference,
        onChangeThemePreference: handleChangeThemePreference,
      }}
    />
  );

  if (inviteParams) {
    return (
      <TooltipProvider delayDuration={350}>
        <PageTelemetry page="invite" />
        <div className="flex min-h-dvh flex-col">
          {header}
          <InviteJoinView
            backend={backend}
            auth={auth}
            invite={inviteParams}
            onJoined={async (joinedSpaceId) => {
              if (!mounted.current) return;
              if (!ownerPreview) clearInviteFromHistory(baseUrl);
              setInviteParams(null);
              setSelectedSpaceId(joinedSpaceId);
              setSessionNonce((n) => n + 1);
              if (canCreateCloudSpace(backend.getAuth())) {
                await checkMigrationAfterAuth(backend.getAuth());
              }
            }}
            onCancel={() => {
              if (!mounted.current) return;
              if (!ownerPreview) clearInviteFromHistory(baseUrl);
              setInviteParams(null);
            }}
          />
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delayDuration={350}>
      <PageTelemetry page="editor" />
      <div
        tabIndex={-1}
        data-tour-return
        className="flex h-dvh flex-col bg-background text-foreground focus:outline-none"
        onKeyDown={(event) => {
          if (compact && sidebarOpen && event.key === 'Escape' && !event.defaultPrevented) {
            closeMobileSidebar();
          }
        }}
      >
      {!boardFullscreen && header}
      {!boardFullscreen && <EditorToolbar
        auth={auth}
        source={activeSource}
        supportsSharing={backend.supportsSharing}
        sidebarOpen={sidebarOpen}
        sidebarToggleRef={sidebarToggleRef}
        onStartTour={onStartTour}
        onToggleSidebar={compact
          ? () => setMobileSidebarOpen((open) => !open)
          : toggleDesktopSidebar}
      />}

      <div className="relative flex min-h-0 flex-1">
        {compact && !boardFullscreen && (
          <div
            aria-hidden="true"
            data-state={sidebarOpen ? 'open' : 'closed'}
            className="sidebar-motion absolute inset-0 z-20 bg-black/45"
            onClick={closeMobileSidebar}
          />
        )}
        {!boardFullscreen && <AppSidebar
          open={sidebarOpen}
          backend={backend}
          auth={auth}
          source={activeSource}
          spaces={spaces}
          spaceListStatus={spaceListStatus}
          selectedSpaceId={selectedSpaceId}
          onSelectSpace={(id) => {
            setSelectedSpaceId(id);
            if (compact) closeMobileSidebar();
          }}
          onOpenChannels={compact ? closeMobileSidebar : undefined}
          exportingExtension={exportingExtension}
          importingFile={importingFile}
          onExportSpace={(extension) => void handleExportSpace(extension)}
          onImportFile={(e) => void handleImportFile(e)}
          themePreference={themePreference}
          onChangeThemePreference={handleChangeThemePreference}
          preview={previewControls ? {
            preset,
            onChangePreset: handleChangePreset,
            previewRole,
            onChangePreviewRole: handleChangePreviewRole,
            storageKind,
            onChangeStorageKind: handleChangeStorageKind,
            onResetPreset: () => void handleResetPreset(),
            onPreviewMigration: () => void handlePreviewMigration(),
            onPreviewInvite: handlePreviewInvite,
            onStartTour: () => {
              if (compact) closeMobileSidebar();
              onStartTour();
            },
          } : undefined}
        />}

        <main inert={compact && sidebarOpen && !boardFullscreen} className="relative flex min-w-0 flex-1 flex-col">
          {!boardFullscreen && loadError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
            >
              <span>スペースの読み込みに失敗しました: {loadError}</span>
              <button type="button" onClick={() => setLoadError(null)} className="shrink-0 underline">
                閉じる
              </button>
            </div>
          )}
          {!boardFullscreen && malformedParts.size > 0 && (
            <div role="alert" className="max-h-32 overflow-auto border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink">
              <p>検証エラーのあるパーツは盤面に表示できません。元のデータは保存されています。</p>
              <ul className="list-disc pl-4">
                {[...malformedParts].map(([id, issues]) => (
                  <li key={id}>{id} — {issues.map(({ message }) => message).join(' ')}</li>
                ))}
              </ul>
            </div>
          )}
          {!boardFullscreen && syncError !== null && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
            >
              <span>
                同期エラー: {syncError instanceof Error ? syncError.message : String(syncError)}
              </span>
              <button type="button" onClick={clearSyncError} className="shrink-0 underline">
                閉じる
              </button>
            </div>
          )}
          {!boardFullscreen && ioError && (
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
          {!boardFullscreen && editNotice && (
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
            {currentSpaceId ? (
              <BoardWorkspace
                theme={resolvedTheme}
                onInit={handleBoardInit}
                fullscreen={boardFullscreen}
                onFullscreenChange={(open) => setFullscreenSession(open ? activeSession : null)}
                onDuplicateVersion={handleDuplicateVersion}
                personalTemplates={personalTemplates}
                sharedTemplates={sharedTemplates}
              />
            ) : spaceListStatus !== 'ready' ? (
              <div className="flex h-full items-center justify-center bg-board-canvas p-6">
                <SpaceListFeedback status={spaceListStatus} />
              </div>
            ) : spaces.length === 0 ? (
              <div className="flex h-full items-center justify-center bg-board-canvas p-6">
                <div className="max-w-sm space-y-3 rounded-lg border bg-card p-5 text-center text-xs shadow-xs">
                  <p className="text-sm font-semibold text-foreground">開くスペースがありません</p>
                  <p className="leading-relaxed text-muted-foreground">
                    新しいスペースを作成するか、`.conflux` / `.json` ファイルを読み込んで作業を開始できます。
                  </p>
                  {(auth.kind === 'guest' || canCreateCloudSpace(auth)) && (
                    <button
                      type="button"
                      onClick={() => setActiveDialog('create-space')}
                      className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      新しいスペースを作成
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </main>
      </div>

      {!boardFullscreen && <SiteFooter />}

      <ShareSpaceDialog
        open={activeDialog === 'share' || activeDialog === 'share-delete'}
        focusDeleteSection={activeDialog === 'share-delete'}
        onOpenChange={(o) => setActiveDialog(o ? 'share' : 'none')}
        backend={backend}
        auth={auth}
        role={currentRole}
        source={activeSource}
        spaceId={currentSpaceId}
        spaceName={activeSpaceName}
        onOpenAuth={() => setActiveDialog('auth')}
        onSpaceRenamed={refreshSpaceList}
        onSpaceTransferred={() => {
          if (previewControls) setSessionNonce((n) => n + 1);
          else refreshSpaceList();
          setEditNotice('オーナーを譲渡しました。');
        }}
        onSpaceDeleted={handleSpaceRemovedOrLeft}
        onSpaceLeft={handleSpaceRemovedOrLeft}
      />

      <AuthDialog
        open={activeDialog === 'auth'}
        onOpenChange={(o) => setActiveDialog(o ? 'auth' : 'none')}
        backend={backend}
        auth={auth}
        onAuthenticated={checkMigrationAfterAuth}
        onSignedOut={() => {
          setSelectedSpaceId(null);
          setSessionNonce((n) => n + 1);
        }}
      />

      <LoginMigrationDialog
        open={activeDialog === 'migration'}
        onOpenChange={(o) => setActiveDialog(o ? 'migration' : 'none')}
        backend={backend}
        plan={migrationPlan}
        onCompleted={handleMigrationCompleted}
      />

      <CreateSpaceDialog
        open={activeDialog === 'create-space'}
        onOpenChange={(o) => setActiveDialog(o ? 'create-space' : 'none')}
        backend={backend}
        auth={auth}
        onCreated={handleSpaceCreated}
        onOpenAuth={() => setActiveDialog('auth')}
      />
      </div>
    </TooltipProvider>
  );
}
