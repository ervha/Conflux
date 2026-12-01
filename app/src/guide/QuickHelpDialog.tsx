import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { recordTelemetryEvent } from '@/telemetry/browser';

import { KeyboardShortcutList } from './KeyboardShortcutList';

export function QuickHelpDialog({ control, onStartTour }: {
  readonly control?: { onClose: () => void };
  readonly onStartTour?: () => void;
} = {}) {
  const [open, setOpen] = useState(false);
  const controlledOpened = useRef(false);

  useEffect(() => {
    if (!control || controlledOpened.current) return;
    controlledOpened.current = true;
    recordTelemetryEvent('quick_help_open');
  }, [control]);

  return (
    <Dialog open={control ? true : open} onOpenChange={(next) => {
      if (!control && next && !open) recordTelemetryEvent('quick_help_open');
      setOpen(next);
      if (!next) control?.onClose();
    }}>
      {!control && <DialogTrigger asChild>
        <Button size="sm" variant="ghost">ヘルプ</Button>
      </DialogTrigger>}
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>ヘルプ</DialogTitle>
        </DialogHeader>
        <DialogBody className="leading-relaxed">
          <section className="space-y-2">
            <h3 className="font-semibold">基本操作</h3>
            <ul className="list-disc space-y-1 ps-4">
              <li>スペースを作成するか、一覧から選びます。</li>
              <li>「パーツを追加」からキューブ種別を選びます。名前や設定は「パーツを編集」から変更できます。</li>
              <li>パーツはドラッグで移動できます。盤面の空白をドラッグすると表示範囲が移動し、スクロールで拡大・縮小できます。</li>
              <li>コネクト設定で送信側と受信側に同じチャンネルを指定すると、パーツがつながります。</li>
            </ul>
          </section>
          <section className="space-y-2 border-t pt-4">
            <h3 className="font-semibold">キーボードショートカット</h3>
            <KeyboardShortcutList />
          </section>
          <section className="space-y-2 border-t pt-4">
            <h3 className="font-semibold">困ったとき</h3>
            <p>ヘッダーの「問題を報告」から送信できます。</p>
          </section>
        </DialogBody>
        <DialogFooter>
          {onStartTour && (
            <Button size="sm" variant="outline" onClick={() => {
              setOpen(false);
              control?.onClose();
              onStartTour();
            }}>ガイドツアーを再生</Button>
          )}
          <Button asChild size="sm" variant="outline">
            <a href="/help/" target="_blank" rel="noopener">詳しいヘルプを開く</a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
