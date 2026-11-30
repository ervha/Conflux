import type { Ref } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  PanelLeft,
  Pencil,
  RefreshCw,
  Share2,
  User,
  WifiOff,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  deriveSpaceCapabilities,
  type AuthState,
  type Role,
  type SpaceSource,
  type SyncStatus,
} from '@/data';
import { useBoardStore } from '@/stores/useBoardStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { TrashDialog } from '@/spaces/TrashDialog';
import { QuickHelpDialog } from '@/guide/QuickHelpDialog';

export interface EditorToolbarProps {
  readonly sidebarOpen: boolean;
  readonly sidebarToggleRef: Ref<HTMLButtonElement>;
  readonly onToggleSidebar: () => void;
  readonly auth: AuthState;
  readonly source: SpaceSource | null;
  readonly supportsSharing: boolean;
}

const SYNC_META: Readonly<
  Record<
    SyncStatus,
    {
      readonly label: string;
      readonly detail: string;
      readonly badgeVariant: 'secondary' | 'info' | 'warning' | 'danger';
      readonly dotClass: string;
    }
  >
> = {
  saved: {
    label: '保存済み',
    detail: 'すべての変更が保存されています',
    badgeVariant: 'secondary',
    dotClass: 'bg-board-success',
  },
  saving: {
    label: '保存中',
    detail: '変更を同期しています',
    badgeVariant: 'info',
    dotClass: 'bg-board-info',
  },
  reconnecting: {
    label: '再接続中',
    detail: 'サーバーとの接続を復帰しています',
    badgeVariant: 'warning',
    dotClass: 'bg-board-warning',
  },
  offline: {
    label: 'オフライン',
    detail: 'オフライン状態です。オンライン復帰時に同期されます',
    badgeVariant: 'warning',
    dotClass: 'bg-board-warning',
  },
  error: {
    label: '保存エラー',
    detail: '同期または保存に失敗しました。クリックして詳細確認・エラー解除ができます',
    badgeVariant: 'danger',
    dotClass: 'bg-destructive',
  },
};

const ROLE_LABEL: Readonly<Record<Role, string>> = {
  owner: 'オーナー',
  editor: '編集者',
  viewer: '閲覧者',
};

function SyncStatusIcon({ status }: { readonly status: SyncStatus }) {
  switch (status) {
    case 'saved':
      return <CheckCircle2 className="size-3 shrink-0 text-board-success" aria-hidden="true" />;
    case 'saving':
      return <Loader2 className="size-3 shrink-0 animate-spin text-board-info" aria-hidden="true" />;
    case 'reconnecting':
      return <RefreshCw className="size-3 shrink-0 animate-spin text-board-warning" aria-hidden="true" />;
    case 'offline':
      return <WifiOff className="size-3 shrink-0 text-board-warning" aria-hidden="true" />;
    case 'error':
      return <AlertCircle className="size-3 shrink-0 text-board-danger-ink" aria-hidden="true" />;
  }
}

export function EditorToolbar({
  auth, source, supportsSharing, sidebarOpen, sidebarToggleRef, onToggleSidebar,
}: EditorToolbarProps) {
  const setActiveDialog = useShellStore((s) => s.setActiveDialog);

  const spaceId = useSpaceStore((s) => s.spaceId);
  const role = useSpaceStore((s) => s.role);
  const activeSpaceName = useSpaceStore((s) => s.content.name);
  const partsCount = useSpaceStore((s) => s.content.parts.size);
  const saveStatus = useSpaceStore((s) => s.saveStatus);
  const clearError = useSpaceStore((s) => s.clearError);
  const edgeCount = useBoardStore((s) => s.edges.length);

  const caps = deriveSpaceCapabilities({ role, auth, source, supportsSharing });
  const syncInfo = SYNC_META[saveStatus];

  const authButtonLabel =
    auth.kind === 'google'
      ? auth.displayName || 'Google'
      : auth.kind === 'email'
        ? 'メールログイン'
        : auth.kind === 'anonymous'
        ? '匿名ログイン'
        : 'ゲスト';

  return (
    <div className="flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-x-2 border-b bg-surface-chrome px-3 py-1 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={sidebarOpen ? 'サイドバーを閉じる' : 'サイドバーを開く'}
          aria-expanded={sidebarOpen}
          aria-controls="sidebar"
          ref={sidebarToggleRef}
          onClick={onToggleSidebar}
        >
          <PanelLeft />
        </Button>

        {activeSpaceName && (
          <div className="hidden min-w-0 items-center gap-1.5 sm:flex">
            <span className="max-w-[200px] truncate text-xs font-medium text-foreground">
              {activeSpaceName}
            </span>
            {role && (
              <Badge variant={role === 'owner' ? 'outline' : 'secondary'} className="py-0 text-xs">
                {ROLE_LABEL[role]}
              </Badge>
            )}
            {caps.canRenameSpace && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="スペース名と共有を開く"
                onClick={() => setActiveDialog('share')}
              >
                <Pencil />
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
        <span className="hidden font-mono text-xs tabular-nums text-muted-foreground lg:inline">
          {partsCount} パーツ / {edgeCount} 本
        </span>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`同期状態: ${syncInfo.label}`}
              onClick={() => {
                if (saveStatus === 'error') clearError();
              }}
              className="mobile-touch-target inline-flex h-7 items-center gap-1.5 rounded-md border bg-surface-subtle px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
              <span className={`size-1.5 shrink-0 rounded-full ${syncInfo.dotClass}`} aria-hidden="true" />
              <SyncStatusIcon status={saveStatus} />
              <span className="hidden min-[420px]:inline">{syncInfo.label}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent>{syncInfo.detail}</TooltipContent>
        </Tooltip>
        <TrashDialog />

        <Button
          type="button"
          size="xs"
          variant="outline"
          aria-label="共有"
          disabled={!spaceId}
          onClick={() => setActiveDialog('share')}
        >
          <Share2 />
          <span className="hidden sm:inline">共有</span>
        </Button>

        <Button
          type="button"
          size="xs"
          aria-label={authButtonLabel}
          variant={auth.kind === 'google' || auth.kind === 'email' ? 'secondary' : 'outline'}
          onClick={() => setActiveDialog('auth')}
        >
          <User />
          <span className="hidden max-w-[96px] truncate sm:inline">{authButtonLabel}</span>
        </Button>

        <QuickHelpDialog />
      </div>
    </div>
  );
}
