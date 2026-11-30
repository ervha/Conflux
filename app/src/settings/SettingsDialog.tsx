// 設定ダイアログ（P16: 外観テーマ・盤面操作設定・保存同期方針の読み取り専用表示）。
// 自動保存のオンオフ設定は設けない（P16）。
import { ReportDialog } from '@/reports/ReportDialog';
import type { AppBackend } from '@/backend';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  loadLocalUserPreferences,
  saveLocalUserPreferences,
  type AuthState,
  type ThemePreference,
} from '@/data';
import { useBoardStore } from '@/stores/useBoardStore';
import pkg from '../../package.json';

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly themePreference: ThemePreference;
  readonly onChangeThemePreference: (pref: ThemePreference) => void;
}

const THEME_OPTIONS: readonly { readonly value: ThemePreference; readonly label: string }[] = [
  { value: 'light', label: 'ライト' },
  { value: 'dark', label: 'ダーク' },
  { value: 'system', label: 'システム' },
];

export function SettingsDialog({
  open,
  onOpenChange,
  backend,
  auth,
  themePreference,
  onChangeThemePreference,
}: SettingsDialogProps) {
  const snapToGrid = useBoardStore((s) => s.snapToGrid);
  const orthogonal = useBoardStore((s) => s.orthogonal);
  const showMinimap = useBoardStore((s) => s.showMinimap);
  const setPreference = useBoardStore((s) => s.setPreference);

  const handleThemeSelect = (next: ThemePreference) => {
    onChangeThemePreference(next);
  };

  const handleBoardToggle = (key: 'snapToGrid' | 'orthogonal' | 'showMinimap', value: boolean) => {
    setPreference(key, value);
    const nextBoard = {
      snapToGrid: key === 'snapToGrid' ? value : snapToGrid,
      orthogonal: key === 'orthogonal' ? value : orthogonal,
      showMinimap: key === 'showMinimap' ? value : showMinimap,
    };
    const local = loadLocalUserPreferences();
    const prefs = { theme: themePreference, board: nextBoard };
    saveLocalUserPreferences({ ...local, ...prefs });
    if (auth.kind !== 'guest') {
      void backend.saveUserPreferences(local.catalogThemeOverride ? { board: nextBoard } : prefs);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-label="アプリケーション設定">
        <DialogHeader>
          <DialogTitle>設定</DialogTitle>
          <DialogDescription>
            外観と盤面の既定表示を設定します。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 p-5 text-xs">
          <div className="space-y-2">
            <span className="font-semibold text-foreground">外観テーマ</span>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="外観テーマ選択">
              {THEME_OPTIONS.map((opt) => {
                const active = themePreference === opt.value;
                return (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={active ? 'default' : 'outline'}
                    aria-pressed={active}
                    onClick={() => handleThemeSelect(opt.value)}
                  >
                    {opt.label}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t pt-4">
            <span className="block font-semibold text-foreground">盤面の操作設定</span>

            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="setting-snap">40px 格子吸着</Label>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  ノードを離した位置を 40px 単位へ揃えます
                </p>
              </div>
              <Switch
                id="setting-snap"
                checked={snapToGrid}
                onCheckedChange={(v) => handleBoardToggle('snapToGrid', v)}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="setting-orthogonal">直角配線</Label>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  盤面と SVG / PNG 書き出しの配線を直角にします
                </p>
              </div>
              <Switch
                id="setting-orthogonal"
                checked={orthogonal}
                onCheckedChange={(v) => handleBoardToggle('orthogonal', v)}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="setting-minimap">ミニマップ表示</Label>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  盤面右上に全体見取り図を表示します
                </p>
              </div>
              <Switch
                id="setting-minimap"
                checked={showMinimap}
                onCheckedChange={(v) => handleBoardToggle('showMinimap', v)}
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border bg-surface-subtle p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">保存と同期の方針</span>
              <Badge variant="outline" className="font-mono text-[10px]">
                v{pkg.version}
              </Badge>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              自動保存の切り替えはありません。ログイン中はクラウドへ自動同期し、ゲスト時は端末内（IndexedDB）へ自動保存します。
            </p>
            <p className="font-mono text-[11px] text-muted-foreground">
              接続先: {backend.label}
            </p>
          </div>
          <ReportDialog sendReport={backend.sendReport} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
