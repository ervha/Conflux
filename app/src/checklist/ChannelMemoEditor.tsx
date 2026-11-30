import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { formatChannel } from '@/domain';
import type { WiringChecklistPanelProps } from './types';

interface ChannelMemoEditorProps {
  readonly channel: number;
  readonly memo: string;
  readonly onSave: WiringChecklistPanelProps['onSaveMemo'];
}

export function ChannelMemoEditor({ channel, memo, onSave }: ChannelMemoEditorProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const channelLabel = `CH ${formatChannel(channel)}`;
  const action = memo.trim() ? '編集' : '追加';

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setDraft(memo);
          setError(null);
        }
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="xs" aria-label={`${channelLabel} の用途メモを${action}`}>
          {action}
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{channelLabel} の用途メモ</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            try {
              onSave(channel, draft.trim());
              setOpen(false);
            } catch (err) {
              setError(err instanceof Error ? err.message : '用途メモの保存に失敗しました。');
            }
          }}
        >
          <div className="grid gap-2 px-5 py-4">
            <Label htmlFor={inputId}>用途メモ</Label>
            <textarea
              id={inputId}
              className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">キャンセル</Button>
            </DialogClose>
            <Button type="submit">保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
