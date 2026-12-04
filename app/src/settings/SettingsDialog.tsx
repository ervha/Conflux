import { useId, useSyncExternalStore, type ReactNode } from 'react';
import { Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getLocalTelemetryEnabled, subscribeLocalTelemetryEnabled, type ThemePreference,
} from '@/data/localUserPreferences';
import { isProductionTelemetryPage, setTelemetryEnabled } from '@/telemetry/browser';
import { telemetryHelpHref, telemetryReleased } from '@/telemetry/release';
import { Switch } from '@/components/ui/switch';
import { ThemeSelect } from '@/theme/ThemeSelect';
import { emptyReleaseHistoryMessage, releaseEntries } from '@/guide/releaseHistory';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import pkg from '../../package.json';

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly themePreference: ThemePreference;
  readonly onChangeThemePreference: (pref: ThemePreference) => void;
  readonly children?: ReactNode;
}

export function SettingsDialog({
  open, onOpenChange, themePreference, onChangeThemePreference, children,
}: SettingsDialogProps) {
  const telemetryEnabled = useSyncExternalStore(subscribeLocalTelemetryEnabled, getLocalTelemetryEnabled, () => true);
  const telemetryLabel = useId();
  const telemetryDescription = useId();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" size="icon-lg" variant="outline" aria-label="設定" title="設定">
          <Settings />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" aria-label="アプリケーション設定">
        <DialogHeader>
          <DialogTitle>設定</DialogTitle>
          <DialogDescription>
            {children ? '外観、盤面の操作、パーツ仕様一覧の検索を設定します。' : '外観テーマとアプリの版番号を確認できます。'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 p-5 text-xs">
          <div className="grid gap-2">
            <span className="font-semibold text-foreground">外観テーマ</span>
            <ThemeSelect
              value={themePreference}
              onChange={onChangeThemePreference}
              className="h-10"
            />
          </div>

          {children}
          <div className="grid gap-2 border-t pt-4">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={telemetryLabel} className="font-semibold text-foreground">
                使用状況とエラー情報を送信する
              </label>
              <Switch
                id={telemetryLabel}
                aria-describedby={telemetryDescription}
                checked={telemetryEnabled}
                onCheckedChange={setTelemetryEnabled}
              />
            </div>
            <p id={telemetryDescription} className="leading-relaxed text-muted-foreground">
              {!telemetryEnabled
                ? '使用状況とエラー情報の送信は停止しています。'
                : telemetryReleased && isProductionTelemetryPage()
                  ? 'アプリの改善のため、操作とエラーの種類や回数を匿名で送信します。'
                  : '操作とエラーの種類や回数を端末内で集計します。現在は送信を開始していません。'}
            </p>
            <a href={telemetryHelpHref} className="w-fit text-primary underline underline-offset-2">詳しく見る</a>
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
            <a href={import.meta.env.BASE_URL + 'changelog/'} className="inline-block text-primary underline underline-offset-2">
              更新履歴を開く
            </a>
          </section>
          <div className="flex flex-col items-start gap-2">
            <a href="https://github.com/sponsors/ervha" target="_blank" rel="noreferrer" className="text-muted-foreground underline underline-offset-2">
              開発を支援する
            </a>
            <a href={import.meta.env.BASE_URL + 'mcp/'} target="_blank" rel="noopener noreferrer" className="text-muted-foreground underline underline-offset-2">
              AI との連携
            </a>
            <a href={import.meta.env.BASE_URL + 'sitemap/'} className="text-muted-foreground underline underline-offset-2">
              サイトマップ
            </a>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
