// 編集の差分履歴（J6）を表示し、30 日以内の過去の版へ巻き戻す補助パネル。
// メモリ上の元に戻す（UndoStack）およびシミュレーションタイムラインとは独立して扱う。
import { Lock, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { DiffEntryOrigin, DiffHistoryEntry, RewindTarget } from '@/data';
import { useSpaceStore } from '@/stores/useSpaceStore';

const ORIGIN_LABEL: Readonly<Record<DiffEntryOrigin, string>> = {
  edit: '編集',
  undo: 'Undo',
  redo: 'Redo',
  rewind: '巻き戻し',
};

const TIME_FORMATTER = new Intl.DateTimeFormat('ja-JP', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function formatTimestamp(ms: number): string {
  return TIME_FORMATTER.format(new Date(ms));
}

interface PendingConfirm {
  readonly target: RewindTarget;
  readonly label: string;
}

export function EditHistoryPanel({ onClose }: { readonly onClose: () => void }) {
  const history = useSpaceStore((s) => s.history);
  const canEdit = useSpaceStore((s) => s.canEdit);
  const rewindTo = useSpaceStore((s) => s.rewindTo);

  const [confirmTarget, setConfirmTarget] = useState<PendingConfirm | null>(null);
  const [rewinding, setRewinding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reversed = [...history].reverse();

  const handleConfirmRewind = async () => {
    if (!confirmTarget) return;
    const pending = confirmTarget;
    setConfirmTarget(null);
    setRewinding(true);
    setNotice(null);
    setError(null);
    try {
      const res = await rewindTo(pending.target);
      if (!res) return;
      await res.done;
      if (res.skipped.length > 0) {
        setNotice(`「${pending.label}」へ巻き戻しました（一部スキップ: ${res.skipped.join(', ')}）`);
      } else {
        setNotice(`「${pending.label}」へ巻き戻しました（${res.rewoundCount} 件の差分を逆適用）`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '巻き戻しに失敗しました。');
    } finally {
      setRewinding(false);
    }
  };

  return (
    <section
      aria-label="編集の差分履歴"
      className="flex h-full flex-col bg-card text-card-foreground"
    >
      <div className="flex items-start justify-between gap-2 border-b bg-board-chrome/70 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">編集履歴</h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Change 単位の差分を自動記録（保持期間 30 日 / {history.length} 件）
          </p>
        </div>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="編集履歴を閉じる" onClick={onClose}>
          <X />
        </Button>
      </div>

      {!canEdit && (
        <div className="flex items-center gap-2 border-b bg-muted/60 px-4 py-2 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>閲覧専用のため履歴へ巻き戻せません</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b bg-board-info-subtle px-4 py-2 text-xs text-board-info"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="shrink-0 underline">
            閉じる
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b bg-board-danger-subtle px-4 py-2 text-xs text-board-danger-ink"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="shrink-0 underline">
            閉じる
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {reversed.length === 0 ? (
          <p className="py-8 text-center text-xs leading-relaxed text-muted-foreground">
            まだ編集の差分履歴はありません。パーツやメモを変更するとここに記録されます。
          </p>
        ) : (
          <ol className="flex flex-col gap-2">
            {reversed.map((entry: DiffHistoryEntry, idx) => {
              const isLatest = idx === 0;
              return (
                <li
                  key={entry.id}
                  className={`rounded-lg border p-2.5 text-xs ${
                    isLatest ? 'border-board-info bg-board-info-subtle/45' : 'border-border bg-background'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Badge variant="outline" className="rounded-[4px] px-1.5 py-0 text-[10px]">
                        {ORIGIN_LABEL[entry.origin]}
                      </Badge>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        #{entry.seq}
                      </span>
                      <span className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                    </div>
                    {isLatest && (
                      <Badge variant="secondary" className="shrink-0 rounded-[4px] py-0 text-[10px]">
                        現在の版
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1.5 font-medium text-foreground">{entry.summary}</p>
                  {!isLatest && (
                    <div className="mt-2 flex justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={!canEdit || rewinding}
                        onClick={() =>
                          setConfirmTarget({
                            target: { kind: 'after', entryId: entry.id },
                            label: `#${entry.seq} ${entry.summary}`,
                          })
                        }
                      >
                        <RotateCcw />
                        この時点へ戻す
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}

            <li className="rounded-lg border border-dashed border-border bg-muted/30 p-2.5 text-xs">
              <p className="font-medium text-muted-foreground">記録開始前の状態</p>
              <div className="mt-2 flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={!canEdit || rewinding}
                  onClick={() =>
                    setConfirmTarget({
                      target: { kind: 'before-oldest' },
                      label: '記録開始前の状態',
                    })
                  }
                >
                  <RotateCcw />
                  記録開始前へ戻す
                </Button>
              </div>
            </li>
          </ol>
        )}
      </div>

      <AlertDialog
        open={Boolean(confirmTarget)}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>過去の版へ巻き戻し</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmTarget
                ? `開いているスペースを「${confirmTarget.label}」時点の内容へ戻します。この操作自体も履歴に残り、Ctrl+Z で取り消せます。`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="default" onClick={() => void handleConfirmRewind()}>
              巻き戻す
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
