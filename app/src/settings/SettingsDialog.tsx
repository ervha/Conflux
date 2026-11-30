import type { ReactNode } from 'react';
import { Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ThemePreference } from '@/data/localUserPreferences';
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
          <a href={import.meta.env.BASE_URL + 'sitemap/'} className="inline-block text-muted-foreground underline underline-offset-2">
            サイトマップ
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
