import { useState } from 'react';
import type { AppBackend } from '@/backend';
import {
  DEFAULT_CATALOG_FUZZY_SEARCH,
  loadLocalUserPreferences,
  saveLocalUserPreferences,
  type ThemePreference,
} from '@/data/localUserPreferences';
import type { AuthState } from '@/data';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useBoardStore } from '@/stores/useBoardStore';

interface EditorSettingsProps {
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly themePreference: ThemePreference;
  readonly ownerPreview: boolean;
  readonly onStartTour?: () => void;
  readonly onChangeOwnerPreview?: (enabled: boolean) => void;
}

export function EditorSettings({
  backend, auth, themePreference, ownerPreview, onChangeOwnerPreview, onStartTour,
}: EditorSettingsProps) {
  const [catalogFuzzySearch, setCatalogFuzzySearch] = useState(
    () => loadLocalUserPreferences().catalogFuzzySearch ?? DEFAULT_CATALOG_FUZZY_SEARCH,
  );

  const handleCatalogSearchToggle = (checked: boolean) => {
    setCatalogFuzzySearch(checked);
    if (!ownerPreview) saveLocalUserPreferences({ ...loadLocalUserPreferences(), catalogFuzzySearch: checked });
  };

  const propagationRoundMs = useBoardStore((s) => s.propagationRoundMs);
  const setPropagationRoundMs = useBoardStore((s) => s.setPropagationRoundMs);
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
    if (!ownerPreview) saveLocalUserPreferences({ ...local, ...prefs });
    if (auth.kind !== 'guest') {
      void backend.saveUserPreferences(local.catalogThemeOverride ? { board: nextBoard } : prefs);
    }
  };

  return (
    <>
    {onStartTour && <Button size="sm" variant="outline" onClick={onStartTour}>ガイドツアーを再生</Button>}
    {onChangeOwnerPreview && (
      <div className="flex items-center justify-between gap-3 border-t pt-4">
        <div>
          <Label htmlFor="setting-owner-preview">確認用モード</Label>
          <p id="setting-owner-preview-description" className="mt-0.5 text-xs text-muted-foreground">
            ブラウザ内のサンプルデータで操作を確認できます。
          </p>
        </div>
        <Switch
          id="setting-owner-preview"
          aria-describedby="setting-owner-preview-description"
          checked={ownerPreview}
          onCheckedChange={onChangeOwnerPreview}
        />
      </div>
    )}
    <div className="space-y-3 border-t pt-4">
      <span className="block font-semibold text-foreground">盤面の操作設定</span>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="setting-propagation-interval">伝搬の間隔</Label>
        <div className="flex items-center gap-2">
          <input id="setting-propagation-interval" type="range" min={100} max={300} step={1} value={propagationRoundMs} onChange={(event) => setPropagationRoundMs(Number(event.target.value), !ownerPreview)} />
          <span>{propagationRoundMs} ms</span>
        </div>
      </div>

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
        自動保存の切り替えはありません。ログイン中はクラウドへ自動同期し、ゲスト時は端末内へ自動保存します。
      </p>
    </div>
    </>
  );
}
