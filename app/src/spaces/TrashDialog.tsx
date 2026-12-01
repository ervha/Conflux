import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import type { SpaceSession, TrashedPart } from '@/data';
import { getCubeLabel } from '@/domain';
import { useSpaceStore } from '@/stores/useSpaceStore';

type TrashList =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; items: TrashedPart[] };

const dateFormat = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
const partName = ({ part }: TrashedPart) => part.name.trim() || getCubeLabel(part.cubeType);

function TrashContents({ session }: { session: SpaceSession }) {
  const canEdit = useSpaceStore((s) => s.canEdit);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [list, setList] = useState<TrashList>({ kind: 'loading' });
  const [revision, setRevision] = useState(0);
  const [confirm, setConfirm] = useState<TrashedPart | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    void session.listTrash().then(
      (items) => { if (current) setList({ kind: 'ready', items }); },
      () => { if (current) setList({ kind: 'error' }); },
    );
    return () => { current = false; };
  }, [session, revision]);

  async function changePart(item: TrashedPart, action: 'restore' | 'purge') {
    if (!useSpaceStore.getState().canEdit || busy) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const items = await session.listTrash();
      setList({ kind: 'ready', items });
      const current = items.find(({ part, deletedAt }) => part.id === item.part.id && deletedAt === item.deletedAt);
      if (!current) {
        setError('このパーツはごみ箱にありません。');
        return;
      }
      const id = current.part.id;
      const space = useSpaceStore.getState();
      if (space.session !== session || !space.canEdit) return;
      await space.dispatch(
        action === 'restore' ? { type: 'restorePart', part: current.part } : { type: 'purgePart', id },
      ).done;
      setList({ kind: 'ready', items: items.filter(({ part }) => part.id !== id) });
      setNotice(action === 'restore' ? 'パーツを復元しました。' : 'パーツを完全に削除しました。');
    } catch {
      setError(action === 'restore' ? 'パーツを復元できませんでした。' : 'パーツを完全に削除できませんでした。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle ref={headingRef} tabIndex={-1}>ごみ箱</DialogTitle>
        <DialogDescription>ごみ箱に移したパーツは30日後に自動で完全削除されます。</DialogDescription>
      </DialogHeader>
      <div className="space-y-3 px-5 py-4 text-sm">
        {!canEdit && <p className="text-muted-foreground">閲覧専用です。</p>}
        {list.kind === 'loading' && <p role="status">読み込み中…</p>}
        {list.kind === 'error' && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert">ごみ箱を読み込めませんでした。</p>
            <Button size="sm" variant="outline" onClick={() => {
              setList({ kind: 'loading' });
              setRevision((value) => value + 1);
            }}>再読み込み</Button>
          </div>
        )}
        {list.kind === 'ready' && (list.items.length === 0 ? (
          <p className="text-muted-foreground">ごみ箱は空です。</p>
        ) : (
          <ul className="divide-y overflow-hidden rounded-md border">
            {list.items.map((item) => (
              <li key={item.part.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 break-all">
                  <p className="font-medium">{partName(item)}</p>
                  <time className="text-xs text-muted-foreground" dateTime={new Date(item.deletedAt).toISOString()}>
                    {dateFormat.format(item.deletedAt)} に削除
                  </time>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void changePart(item, 'restore')}>
                      復元
                    </Button>
                    <Button size="sm" variant="destructive" disabled={busy} onClick={() => setConfirm(item)}>
                      完全削除
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ))}
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert" className="text-board-danger-ink">{error}</p>}
      </div>
      <AlertDialog open={confirm !== null && canEdit} onOpenChange={(open) => { if (!open) setConfirm(null); }}>
        <AlertDialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            headingRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>パーツを完全に削除</AlertDialogTitle>
            <AlertDialogDescription className="break-all">
              {confirm && `「${partName(confirm)}」を完全に削除します。このパーツは復元できなくなります。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { if (confirm) void changePart(confirm, 'purge'); }}>
              完全削除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function TrashDialog({ control }: { control?: { onClose: () => void } } = {}) {
  const session = useSpaceStore((s) => s.session);
  const [openedFor, setOpenedFor] = useState<SpaceSession | null>(null);
  const open = session !== null && (control !== undefined || openedFor === session);

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (control && !next) control.onClose();
      else setOpenedFor(next ? session : null);
    }}>
      {!control && <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" aria-label="ごみ箱" disabled={!session}>
          <Trash2 />
          <span className="hidden sm:inline">ごみ箱</span>
        </Button>
      </DialogTrigger>}
      <DialogContent>
        {open && <TrashContents session={session} />}
      </DialogContent>
    </Dialog>
  );
}
