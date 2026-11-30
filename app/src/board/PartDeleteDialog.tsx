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
import { useSpaceStore } from '@/stores/useSpaceStore';

interface PartDeleteDialogProps {
  readonly ids: readonly string[];
  readonly onClose: () => void;
}

export function PartDeleteDialog({ ids, onClose }: PartDeleteDialogProps) {
  const parts = useSpaceStore((s) => s.content.parts);
  const canEdit = useSpaceStore((s) => s.canEdit);
  const targets = ids.flatMap((id) => {
    const part = parts.get(id);
    return part ? [part] : [];
  });
  const [first] = targets;

  return (
    <AlertDialog open={canEdit && Boolean(first)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>パーツを削除</AlertDialogTitle>
          <AlertDialogDescription>
            {first && (targets.length === 1
              ? `「${first.name}」をごみ箱へ移動します。`
              : `選択した ${targets.length} 件のパーツをごみ箱へ移動します。`)}
            元に戻す（Ctrl+Z）で取り消せます。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>キャンセル</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              const space = useSpaceStore.getState();
              if (!space.canEdit || !first) return;
              space.dispatch(targets.length === 1
                ? { type: 'deletePart', id: first.id }
                : { type: 'bulkDelete', ids: targets.map((part) => part.id) });
            }}
          >
            ごみ箱へ移動
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
