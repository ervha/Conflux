import { useState } from 'react';
import { DEFAULT_CATALOG_FUZZY_SEARCH } from '@/data/localUserPreferences';
import { ThemeSelect } from '@/theme/ThemeSelect';
// 設定ダイアログ（P16: 外観テーマ・盤面操作設定・保存同期方針の読み取り専用表示）。
// 自動保存のオンオフ設定は設けない（P16）。
import { ReportDialog } from '@/reports/ReportDialog';
import type { AppBackend } from '@/backend';
import { emptyReleaseHistoryMessage, releaseEntries } from '@/guide/releaseHistory';
import { Badge } from '@/components/ui/badge';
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

export function SettingsDialog({
  open,
  onOpenChange,
  backend,
  auth,
  themePreference,
  onChangeThemePreference,
}: SettingsDialogProps) {
  const [catalogFuzzySearch, setCatalogFuzzySearch] = useState(
    () => loadLocalUserPreferences().catalogFuzzySearch ?? DEFAULT_CATALOG_FUZZY_SEARCH,
  );

  const handleCatalogSearchToggle = (checked: boolean) => {
    setCatalogFuzzySearch(checked);
    saveLocalUserPreferences({ ...loadLocalUserPreferences(), catalogFuzzySearch: checked });
  };

  const snapToGrid = useBoardStore((s) => s.snapToGrid);
  const orthogonal = useBoardStore((s) => s.orthogonal);
  const showMinimap = useBoardStore((s) => s.showMinimap);
  const setPreference = useBoardStore((s) => s.setPreference);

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
            外観、盤面の操作、パーツ仕様一覧の検索を設定します。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 p-5 text-xs">
          <div className="space-y-2">
            <span className="font-semibold text-foreground">外観テーマ</span>
            <ThemeSelect
              value={themePreference}
              onChange={onChangeThemePreference}
              className="block h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>

          <div className="space-y-3 border-t pt-4">
            <span className="block font-semibold text-foreground">盤面の操作設定</span>

            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="setting-snap">40px 格子吸着</Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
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
                <p className="mt-0.5 text-xs text-muted-foreground">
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
                <p className="mt-0.5 text-xs text-muted-foreground">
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

          <div className="space-y-3 border-t pt-4">
            <span className="block font-semibold text-foreground">パーツ仕様一覧</span>
            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="setting-catalog-fuzzy-search">あいまい検索</Label>
                <p id="setting-catalog-fuzzy-search-description" className="mt-0.5 text-xs text-muted-foreground">
                  ひらがな・カタカナや長音などの表記ゆれを含めて検索します
                </p>
              </div>
              <Switch
                id="setting-catalog-fuzzy-search"
                aria-describedby="setting-catalog-fuzzy-search-description"
                checked={catalogFuzzySearch}
                onCheckedChange={handleCatalogSearchToggle}
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border bg-surface-subtle p-3">
            <h3 className="font-semibold text-foreground">保存と同期の方針</h3>
            <p className="leading-relaxed text-muted-foreground">
              自動保存の切り替えはありません。ログイン中はクラウドへ自動同期し、ゲスト時は端末内（IndexedDB）へ自動保存します。
            </p>
            <p className="font-mono text-xs text-muted-foreground">
              接続先: {backend.label}
            </p>
          </div>
          <section className="space-y-2 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-foreground">更新履歴</h3>
              <Badge variant="outline" className="font-mono text-xs">v{pkg.version}</Badge>
            </div>
            {releaseEntries[0] ? (
              <ul className="list-disc space-y-1 ps-4 leading-relaxed text-muted-foreground">
                {releaseEntries[0].summary.map((item, index) => <li key={index}>{item}</li>)}
              </ul>
            ) : (
              <p className="leading-relaxed text-muted-foreground">{emptyReleaseHistoryMessage}</p>
            )}
            <a href="/changelog/" className="inline-block text-primary underline underline-offset-2">
              更新履歴を開く
            </a>
          </section>
          <ReportDialog sendReport={backend.sendReport} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
