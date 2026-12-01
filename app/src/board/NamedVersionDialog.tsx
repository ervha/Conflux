import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useSpaceStore } from '@/stores/useSpaceStore';
import { summarizeVersionRestore } from '@/versions/restore';
import type { VersionAction, VersionControls } from './namedVersionActions';

const dialogCopy = {
  save: { title: '名前つき版を保存', submit: '保存' },
  edit: { title: '名前・メモを変更', submit: '変更を保存' },
  remove: { title: '名前つき版を削除', submit: '削除' },
  restore: { title: '名前つき版を復元', submit: '復元' },
};

export function NamedVersionDialog({ action, controls }: {
  readonly action: VersionAction;
  readonly controls: VersionControls;
}) {
  const id = useId();
  const [name, setName] = useState(action.kind === 'edit' ? action.version.name : '');
  const [note, setNote] = useState(action.kind === 'edit' ? action.version.note ?? '' : '');
  const [backup, setBackup] = useState(false);
  const hasDetails = action.kind === 'save' || action.kind === 'edit' || backup;
  const { title, submit } = dialogCopy[action.kind];
  const allowed = action.kind === 'edit' || action.kind === 'remove' ? controls.canManage(action.version) : controls.canWrite;
  const canSubmit = allowed && !controls.busy && (!hasDetails || name.trim().length > 0);

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !controls.busy) controls.cancel(); }}>
      <DialogContent showCloseButton={!controls.busy}>
        <form onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) void controls.confirm(hasDetails ? { name: name.trim(), note: note.trim() ? note : undefined } : undefined);
        }}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {action.kind === 'save' && '現在の盤面を新しい版として保存します。'}
              {action.kind === 'edit' && `「${action.version.name}」の名前とメモを編集します。`}
              {action.kind === 'remove' && `「${action.version.name}」を削除します。この操作は取り消せません。`}
              {action.kind === 'restore' && `現在の盤面を「${action.version.name}」の内容へ戻します。`}
            </DialogDescription>
          </DialogHeader>
          {(action.kind === 'restore' || hasDetails || controls.error) && (
            <DialogBody>
              {action.kind === 'restore' && (
                <>
                  <RestoreCounts target={action.target} />
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={backup} disabled={controls.busy} onChange={(event) => setBackup(event.target.checked)} />
                    復元前の盤面を版として保存する
                  </label>
                </>
              )}
              {hasDetails && (
                <fieldset disabled={controls.busy} className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor={`${id}-name`}>版名（必須）</Label>
                    <Input id={`${id}-name`} required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${id}-note`}>メモ（任意）</Label>
                    <Textarea id={`${id}-note`} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
                  </div>
                </fieldset>
              )}
              {controls.error && <p role="alert" className="text-destructive">{controls.error}</p>}
            </DialogBody>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={controls.busy} onClick={controls.cancel}>キャンセル</Button>
            <Button type="submit" variant={action.kind === 'remove' ? 'destructive' : 'default'} disabled={!canSubmit}>
              {controls.busy ? '処理中…' : submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RestoreCounts({ target }: { readonly target: Extract<VersionAction, { kind: 'restore' }>['target'] }) {
  const current = useSpaceStore((s) => s.content);
  const { added, changed, trashed, memosChanged } = summarizeVersionRestore(current, target);
  return (
    <div className="space-y-1">
      <p>パーツの追加 {added} 件、変更 {changed} 件、ごみ箱へ移動 {trashed} 件</p>
      <p>チャンネルメモの変更 {memosChanged} 件</p>
    </div>
  );
}
