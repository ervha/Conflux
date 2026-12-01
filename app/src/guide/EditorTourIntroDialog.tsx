import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { editorTourSteps } from './editorTour';

/** ガイドツアー開始前に概要と練習盤面の扱いを案内する確認ダイアログ。 */
export function EditorTourIntroDialog({ open, onStart, onSkip }: {
  readonly open: boolean;
  readonly onStart: () => void;
  readonly onSkip: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip();
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        showCloseButton={false}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader className="pr-5">
          <DialogTitle>ガイドツアーのご案内</DialogTitle>
        </DialogHeader>
        <DialogBody className="leading-relaxed">
          <p>
            パーツの追加から配線、シミュレーション、配線チェックまでの基本操作を、
            {editorTourSteps.length}つのステップで順番に案内します。
          </p>
          <p className="text-muted-foreground">
            練習用の盤面で進めるため、元の盤面や編集中の内容には触りません。
            あとからヘルプや設定でいつでも見直せます。
          </p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" size="sm" variant="outline" onClick={onSkip}>
            スキップ
          </Button>
          <Button type="button" size="sm" onClick={onStart}>
            ガイドを始める
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
