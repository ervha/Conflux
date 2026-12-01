// 新規スペース作成ダイアログ（J3: 権限に応じて端末内またはクラウドに作成）。
import { Lock, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { deriveSpaceCapabilities, type AuthState } from '@/data';
import { recordTelemetryEvent } from '@/telemetry/browser';

export interface CreateSpaceDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly onCreated: (spaceId: string) => Promise<void> | void;
  readonly onOpenAuth: () => void;
}

function CreateSpaceBody({
  onOpenChange,
  backend,
  auth,
  canCreateSpace,
  onCreated,
  onOpenAuth,
}: Omit<CreateSpaceDialogProps, 'open'> & { readonly canCreateSpace: boolean }) {
  const [name, setName] = useState('新しいスペース');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canCreateSpace) return;
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 100) {
      setErrorMsg('スペース名は 1〜100 文字で入力してください。');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const id = await backend.createSpace(trimmed);
      recordTelemetryEvent(auth.kind === 'guest' ? 'space_create_guest' : 'space_create_cloud');
      onOpenChange(false);
      await onCreated(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'スペースの作成に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  if (!canCreateSpace) {
    const isAnonymous = auth.kind === 'anonymous';

    return (
      <div className="space-y-3 p-5 text-xs">
        <div className="flex items-start gap-2 rounded-lg border bg-surface-subtle p-3.5">
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">
              {isAnonymous ? '匿名ログインではスペースを作成できません' : 'メールアドレスの確認が必要です'}
            </p>
            <p className="leading-relaxed text-muted-foreground">
              {isAnonymous
                ? '匿名ログインは招待リンクからの参加（閲覧・編集）専用です。新しく自分のスペースを作成するには、Google アカウントへの紐付けが必要です。'
                : 'スペースを作成するには、確認メールに記載されたリンクを開いてください。'}
            </p>
          </div>
        </div>
        <DialogFooter className="border-t-0 bg-transparent px-0 pb-0">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            閉じる
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onOpenChange(false);
              onOpenAuth();
            }}
          >
            {isAnonymous ? 'Google アカウントに紐付ける' : 'メールアドレスの確認に進む'}
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)}>
      <div className="space-y-3 p-5 text-xs">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-board-danger-ink"
          >
            {errorMsg}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="new-space-name">スペース名</Label>
          <Input
            id="new-space-name"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            placeholder="例: ギミック回路A"
          />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
          キャンセル
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          <Plus />
          {busy ? '作成中...' : '作成する'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CreateSpaceDialog({
  open,
  onOpenChange,
  backend,
  auth,
  onCreated,
  onOpenAuth,
}: CreateSpaceDialogProps) {
  const caps = deriveSpaceCapabilities({
    role: null,
    auth,
    source: null,
    supportsSharing: backend.supportsSharing,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" aria-label="新しいスペースを作成">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>新しいスペースを作成</DialogTitle>
            {caps.canCreateSpace && (
              <Badge variant={caps.canCreateCloudSpace ? 'info' : 'outline'} className="py-0 text-xs">
                {caps.canCreateCloudSpace ? 'クラウド保存' : '端末内保存'}
              </Badge>
            )}
          </div>
          <DialogDescription>
            回路図面とメモ・配線チェックをまとめるスペースを新規作成します。
          </DialogDescription>
        </DialogHeader>

        {open && (
          <CreateSpaceBody
            onOpenChange={onOpenChange}
            backend={backend}
            auth={auth}
            canCreateSpace={caps.canCreateSpace}
            onCreated={onCreated}
            onOpenAuth={onOpenAuth}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
