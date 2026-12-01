// 初回ログイン時・既存 Google アカウント切替時のゲストデータ取り込み選択画面（J1・3.6・P12 共用）。
// 取り込む（import）/ 取り込まない（skip）/ コピーとして残す（keep_copy）の 3 択を提供する。
import { AlertTriangle, CheckCircle2, CloudUpload, Copy, FolderMinus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AppBackend } from '@/backend';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { LoginPlan, MigrationChoice, MigrationResult } from '@/data';
import { recordTelemetryEvent } from '@/telemetry/browser';

export interface LoginMigrationDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly backend: AppBackend;
  readonly plan: LoginPlan | null;
  readonly onCompleted: (result: MigrationResult) => Promise<void> | void;
}

const CHOICE_META: readonly {
  readonly choice: MigrationChoice;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    choice: 'import',
    label: '取り込む',
    description: 'クラウドへ保存し、サーバー確認後に端末内から削除します',
  },
  {
    choice: 'keep_copy',
    label: 'コピーとして残す',
    description: 'クラウドへ保存し、端末内にもコピーを残します',
  },
  {
    choice: 'skip',
    label: '取り込まない',
    description: 'クラウドへは送らず、端末内にそのまま残します',
  },
];

function shortId(id: string): string {
  if (id.length <= 14) return id;
  return `${id.slice(0, 6)}…${id.slice(-4)}`;
}

function LoginMigrationBody({
  onOpenChange,
  backend,
  plan,
  onCompleted,
}: Omit<LoginMigrationDialogProps, 'open'>) {
  const candidates = useMemo(() => plan?.candidates ?? [], [plan]);
  const templates = plan?.templates ?? [];
  const sameNameSet = useMemo(() => new Set(plan?.sameName ?? []), [plan]);

  const [choices, setChoices] = useState<Readonly<Record<string, MigrationChoice>>>(() => {
    const initial: Record<string, MigrationChoice> = {};
    for (const c of candidates) {
      initial[c.id] = 'import';
    }
    for (const c of templates) initial[c.key] = 'import';
    return initial;
  });
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const setAllChoices = (choice: MigrationChoice) => {
    const next: Record<string, MigrationChoice> = {};
    for (const c of candidates) next[c.id] = choice;
    for (const c of templates) next[c.key] = choice;
    setChoices(next);
  };

  const handleExecute = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const map = new Map<string, MigrationChoice>();
      for (const c of candidates) {
        map.set(c.id, choices[c.id] ?? 'skip');
      }
      for (const c of templates) map.set(c.key, choices[c.key] ?? 'skip');
      const result = await backend.executeLoginMigration(map);
      recordTelemetryEvent('auth_migrate_done');
      onOpenChange(false);
      await onCompleted(result);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message}（確認できなかった端末内データは保持しています）`
          : '取り込みに失敗しました。確認できなかった端末内データは保持しています。',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="space-y-4 p-5 text-xs">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-board-danger-ink"
          >
            {errorMsg}
          </div>
        )}

        {candidates.length === 0 && templates.length === 0 ? (
          <p className="py-4 text-center text-muted-foreground">
            取り込み対象のローカルスペースはありません。
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-surface-subtle px-3 py-2">
              <span className="font-medium text-foreground">一括設定 ({candidates.length + templates.length} 件)</span>
              <div className="flex flex-wrap gap-1.5">
                <Button type="button" size="xs" variant="outline" onClick={() => setAllChoices('import')}>
                  すべて取り込む
                </Button>
                <Button type="button" size="xs" variant="outline" onClick={() => setAllChoices('keep_copy')}>
                  すべてコピーを残す
                </Button>
                <Button type="button" size="xs" variant="outline" onClick={() => setAllChoices('skip')}>
                  すべて取り込まない
                </Button>
              </div>
            </div>

            <ul className="space-y-3">
              {candidates.map((space) => {
                const selected = choices[space.id] ?? 'import';
                const isSameName = sameNameSet.has(space.id);
                const memoCount = Object.keys(space.memos).length;
                const checkCount = Object.keys(space.checks).length;

                return (
                  <li key={space.id} className="space-y-2.5 rounded-lg border bg-background p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {space.name}
                          </span>
                          {isSameName && (
                            <Badge variant="warning" className="gap-1 py-0 text-xs">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              クラウドに同名スペースあり
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                          ID: {shortId(space.id)} / {space.parts.size} パーツ / メモ {memoCount} 件 / チェック {checkCount} 件
                        </p>
                      </div>
                    </div>

                    <div className="grid gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label={`${space.name} の取り込み方法`}>
                      {CHOICE_META.map((opt) => {
                        const active = selected === opt.choice;
                        const Icon =
                          opt.choice === 'import'
                            ? CloudUpload
                            : opt.choice === 'keep_copy'
                              ? Copy
                              : FolderMinus;
                        return (
                          <button
                            key={opt.choice}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            disabled={busy}
                            onClick={() =>
                              setChoices((prev) => ({ ...prev, [space.id]: opt.choice }))
                            }
                            className={`flex flex-col items-start gap-1 rounded-md border p-2 text-left transition-colors ${
                              active
                                ? 'border-board-info bg-board-info-subtle/60 text-foreground'
                                : 'border-border bg-card hover:bg-muted/60'
                            }`}
                          >
                            <span className="flex items-center gap-1 font-semibold">
                              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                              <span>{opt.label}</span>
                            </span>
                            <span className="text-xs leading-snug text-muted-foreground">
                              {opt.description}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
              {templates.map(({ key, entry, sameName }) => (
                <li key={key} className="space-y-2 rounded-lg border bg-background p-3.5">
                  <div className="font-semibold">個人用テンプレート: {entry.name}</div>
                  {sameName && <span>クラウドに同名テンプレートあり</span>}
                  <div className="grid gap-1.5 sm:grid-cols-3" role="radiogroup" aria-label={`${entry.name} の取り込み方法`}>
                    {CHOICE_META.map((opt) => (
                      <button key={opt.choice} type="button" role="radio" aria-checked={(choices[key] ?? 'import') === opt.choice}
                        disabled={busy} onClick={() => setChoices((prev) => ({ ...prev, [key]: opt.choice }))}
                        className="rounded-md border p-2 text-left aria-checked:border-board-info">
                        <span className="font-semibold">{opt.label}</span><br />{opt.description}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
          あとで決める
        </Button>
        {(candidates.length > 0 || templates.length > 0) && (
          <Button type="button" size="sm" disabled={busy} onClick={() => void handleExecute()}>
            <CheckCircle2 />
            {busy ? '処理中...' : '選択した内容で続行'}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

export function LoginMigrationDialog({
  open,
  onOpenChange,
  backend,
  plan,
  onCompleted,
}: LoginMigrationDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" aria-label="ローカルデータの取り込み">
        <DialogHeader>
          <DialogTitle>端末内データのクラウド取り込み</DialogTitle>
          <DialogDescription>
            端末内のスペースと個人用テンプレートの扱いを選択してください。
          </DialogDescription>
        </DialogHeader>

        {open && (
          <LoginMigrationBody
            onOpenChange={onOpenChange}
            backend={backend}
            plan={plan}
            onCompleted={onCompleted}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
