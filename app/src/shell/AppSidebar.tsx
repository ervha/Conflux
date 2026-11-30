// 計装図面型のサイドバー外枠。
// スペース切替・新規作成、共有、入出力、CH一括変更、仕様一覧リンク、ローカルプレビュー切替を提供する。
import {
  ArrowLeftRight,
  BookOpen,
  Download,
  Lock,
  Plus,
  RotateCcw,
  Share2,
  Upload,
} from 'lucide-react';
import { useRef, type ChangeEvent } from 'react';
import { hasPreviewControls, type AppBackend } from '@/backend';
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
  deriveSpaceCapabilities,
  type AuthState,
  type Role,
  type SpaceListItem,
  type SpaceSource,
  type ThemePreference,
} from '@/data';
import { PRESET_LABELS, type PresetId } from '@/preview/presets';
import {
  normalizeAppBasePath,
  resolveAppBaseUrl,
  type PreviewAuthKind,
  type StorageKind,
} from '@/routing';
import { useBoardStore } from '@/stores/useBoardStore';
import { useShellStore } from '@/stores/useShellStore';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { SHELL } from '@/theme/dimensions';

export interface AppSidebarProps {
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly source: SpaceSource | null;
  readonly spaces: readonly SpaceListItem[];
  readonly selectedSpaceId: string | null;
  readonly onSelectSpace: (spaceId: string) => void;
  readonly onOpenChannels?: () => void;
  readonly exportingConflux: boolean;
  readonly importingFile: boolean;
  readonly onExportConflux: () => void;
  readonly onImportFile: (e: ChangeEvent<HTMLInputElement>) => void;
  readonly preset: PresetId;
  readonly onChangePreset: (preset: PresetId) => void;
  readonly previewRole: Role;
  readonly onChangePreviewRole: (role: Role) => void;
  readonly storageKind: StorageKind;
  readonly onChangeStorageKind: (kind: StorageKind) => void;
  readonly themePreference: ThemePreference;
  readonly onChangeThemePreference: (pref: ThemePreference) => void;
  readonly onResetPreset: () => void;
  readonly onPreviewMigration: () => void;
  readonly onPreviewInvite: () => void;
}

const ROLE_LABELS: Readonly<Record<Role, string>> = {
  owner: 'オーナー (変更可)',
  editor: '編集者 (変更可)',
  viewer: '閲覧者 (読み取り専用)',
};

const ROLE_SHORT: Readonly<Record<Role, string>> = {
  owner: 'オーナー',
  editor: '編集',
  viewer: '閲覧',
};

function shortId(id: string): string {
  if (id.length <= 10) return id;
  return `${id.slice(0, 6)}…`;
}

export function AppSidebar({
  backend,
  auth,
  source,
  spaces,
  selectedSpaceId,
  onSelectSpace,
  onOpenChannels,
  exportingConflux,
  importingFile,
  onExportConflux,
  onImportFile,
  preset,
  onChangePreset,
  previewRole,
  onChangePreviewRole,
  storageKind,
  onChangeStorageKind,
  themePreference,
  onChangeThemePreference,
  onResetPreset,
  onPreviewMigration,
  onPreviewInvite,
}: AppSidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const setActiveDialog = useShellStore((s) => s.setActiveDialog);

  const currentSpaceId = useSpaceStore((s) => s.spaceId);
  const activeSpaceName = useSpaceStore((s) => s.content.name);
  const role = useSpaceStore((s) => s.role);
  const toggleDrawer = useBoardStore((s) => s.toggleDrawer);

  const caps = deriveSpaceCapabilities({
    role,
    auth,
    source,
    supportsSharing: backend.supportsSharing,
  });

  const nameCounts = new Map<string, number>();
  for (const sp of spaces) {
    const n = sp.id === currentSpaceId && activeSpaceName ? activeSpaceName : sp.name;
    nameCounts.set(n, (nameCounts.get(n) ?? 0) + 1);
  }

  const baseHref = normalizeAppBasePath(resolveAppBaseUrl());
  const partsCatalogHref = `${baseHref}parts/`;

  const activeSelectSpaceId = selectedSpaceId ?? currentSpaceId ?? spaces[0]?.id ?? '';

  return (
    <aside
      id="sidebar"
      aria-label="サイドバー"
      className="app-sidebar absolute inset-y-0 left-0 z-30 flex shrink-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r bg-surface-chrome p-3.5 shadow-md md:static md:z-auto md:shadow-none"
      style={{ width: SHELL.sidebarWidth }}
    >
      {/* スペース管理 */}
      <section className="space-y-2" aria-label="スペース管理">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">
            スペース
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!caps.canCreateSpace}
            title={
              caps.canCreateSpace
                ? '新しいスペースを作成'
                : 'クラウドスペースの作成には Google ログインまたはメールアドレスの確認が必要です'
            }
            onClick={() => setActiveDialog('create-space')}
          >
            {caps.canCreateSpace ? <Plus /> : <Lock />}
            新規作成
          </Button>
        </div>

        {spaces.length > 0 ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="space-switcher" className="sr-only">
              スペース切替
            </label>
            <Select value={activeSelectSpaceId} onValueChange={onSelectSpace}>
              <SelectTrigger id="space-switcher" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {spaces.map((sp) => {
                  const displayName =
                    sp.id === currentSpaceId && activeSpaceName ? activeSpaceName : sp.name;
                  const dup = (nameCounts.get(displayName) ?? 0) > 1;
                  return (
                    <SelectItem key={sp.id} value={sp.id}>
                      <span className="flex items-center gap-1.5">
                        <span className="truncate">{displayName}</span>
                        {dup && (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            ({shortId(sp.id)})
                          </span>
                        )}
                        <Badge variant="outline" className="py-0 text-[9.5px]">
                          {ROLE_SHORT[sp.role]}
                        </Badge>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <p className="rounded-md border border-dashed px-2.5 py-2 text-[11px] text-muted-foreground">
            表示できるスペースがありません
          </p>
        )}

        <Button
          type="button"
          size="xs"
          variant="outline"
          className="w-full justify-start"
          disabled={!currentSpaceId}
          onClick={() => setActiveDialog('share')}
        >
          <Share2 />
          {caps.canManageSharing
            ? '共有・メンバー管理'
            : caps.canLeaveSpace
              ? 'スペース情報・退出'
              : 'スペース管理・共有'}
        </Button>
      </section>

      <Separator />

      {/* 入出力とツール */}
      <section className="space-y-1.5" aria-label="スペース入出力とツール">
        <span className="block text-[11px] font-semibold tracking-wide text-muted-foreground">
          スペース入出力・ツール
        </span>
        <div className="flex flex-col gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="w-full justify-start"
            disabled={exportingConflux || !currentSpaceId}
            onClick={onExportConflux}
          >
            <Download />
            {exportingConflux ? '書き出し中...' : '書き出し (.conflux)'}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="w-full justify-start"
            disabled={importingFile || !caps.canImportSpace}
            title={
              caps.canImportSpace
                ? 'スペースファイルを読み込み新しいスペースとして追加'
                : '匿名ログインでは新規スペースの読み込みはできません'
            }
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
            onChange={onImportFile}
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="w-full justify-start"
            disabled={!currentSpaceId}
            onClick={() => {
              toggleDrawer('channels');
              onOpenChannels?.();
            }}
          >
            <ArrowLeftRight />
            CH 一括変更
          </Button>
          <Button type="button" size="xs" variant="ghost" className="w-full justify-start" asChild>
            <a href={partsCatalogHref}>
              <BookOpen />
              パーツ仕様一覧
            </a>
          </Button>
        </div>
      </section>

      {hasPreviewControls(backend) && (
        <>
          <Separator />

          <section className="flex flex-1 flex-col gap-3" aria-label="ローカルプレビュー設定">
            <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">
              確認用プリセット・権限
            </span>

            <div className="flex flex-col gap-1">
              <label htmlFor="preview-preset" className="text-[11px] font-medium text-foreground">
                確認用回路
              </label>
              <Select value={preset} onValueChange={(v) => onChangePreset(v as PresetId)}>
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

            <div className="flex flex-col gap-1">
              <label htmlFor="preview-auth" className="text-[11px] font-medium text-foreground">
                認証状態
              </label>
              <Select
                value={auth.kind}
                onValueChange={(v) => backend.setPreviewAuthKind(v as PreviewAuthKind)}
              >
                <SelectTrigger id="preview-auth" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="guest">ゲスト (未ログイン)</SelectItem>
                  <SelectItem value="anonymous">匿名ログイン (招待参加)</SelectItem>
                  <SelectItem value="google">Google ログイン</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="preview-role" className="text-[11px] font-medium text-foreground">
                権限
              </label>
              <Select value={previewRole} onValueChange={(v) => onChangePreviewRole(v as Role)}>
                <SelectTrigger id="preview-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                    <SelectItem
                      key={r}
                      value={r}
                      disabled={auth.kind === 'anonymous' && r === 'owner'}
                    >
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="preview-storage" className="text-[11px] font-medium text-foreground">
                保存先 (ゲスト)
              </label>
              <Select
                value={storageKind}
                onValueChange={(v) => onChangeStorageKind(v as StorageKind)}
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

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-foreground">外観テーマ</span>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant={themePreference === 'light' ? 'default' : 'outline'}
                  onClick={() => onChangeThemePreference('light')}
                >
                  ライト
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={themePreference === 'dark' ? 'default' : 'outline'}
                  onClick={() => onChangeThemePreference('dark')}
                >
                  ダーク
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-foreground">画面確認ショートカット</span>
              <div className="grid grid-cols-2 gap-1">
                <Button type="button" size="xs" variant="outline" onClick={onPreviewMigration}>
                  初回移行 (J1)
                </Button>
                <Button type="button" size="xs" variant="outline" onClick={onPreviewInvite}>
                  招待参加画面
                </Button>
              </div>
            </div>

            <div className="mt-auto pt-2">
              <Separator className="mb-3" />
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="w-full"
                onClick={onResetPreset}
              >
                <RotateCcw />
                回路を初期状態に戻す
              </Button>
            </div>
          </section>
        </>
      )}
    </aside>
  );
}
