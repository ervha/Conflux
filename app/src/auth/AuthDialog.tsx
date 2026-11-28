// アカウント・認証管理ダイアログ（P12・J3・論点 3: ポップアップ既定＋遮断時リダイレクトフォールバック）。
import { AlertTriangle, Link, LogIn, LogOut, ShieldCheck, User } from 'lucide-react';
import { useState } from 'react';
import type { AppBackend } from '@/backend';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isPopupBlockedError, isPopupCancelledError, type AuthState } from '@/data';

export interface AuthDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly onGoogleAuthenticated: (auth: AuthState) => Promise<void> | void;
  readonly onSignedOut: () => Promise<void> | void;
}

function shortId(id: string): string {
  if (id.length <= 18) return id;
  return `${id.slice(0, 8)}…${id.slice(-6)}`;
}

function AuthDialogBody({
  onOpenChange,
  backend,
  auth,
  onGoogleAuthenticated,
  onRequestSignOut,
}: Omit<AuthDialogProps, 'open' | 'onSignedOut'> & {
  readonly onRequestSignOut: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [alreadyInUseError, setAlreadyInUseError] = useState<unknown | null>(null);

  const handleGoogleSignIn = async (method: 'popup' | 'redirect') => {
    setBusy(true);
    setErrorMsg(null);
    setPopupBlocked(false);
    try {
      const next = await backend.signInWithGoogle(method);
      if (!next) return;
      onOpenChange(false);
      await onGoogleAuthenticated(next);
    } catch (err) {
      if (isPopupBlockedError(err)) {
        setPopupBlocked(true);
        setErrorMsg('ポップアップがブロックされました。下の「リダイレクト方式でログイン」をお試しください。');
      } else if (isPopupCancelledError(err)) {
        setErrorMsg('Google ログインがキャンセルされました。');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'ログインに失敗しました。');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLinkGoogle = async (method: 'popup' | 'redirect') => {
    setBusy(true);
    setErrorMsg(null);
    setPopupBlocked(false);
    setAlreadyInUseError(null);
    try {
      const res = await backend.linkAnonymousWithGoogle(method);
      if (!res) return;
      if (res.status === 'already-in-use') {
        setAlreadyInUseError(res.error);
        return;
      }
      onOpenChange(false);
      await onGoogleAuthenticated(res.auth);
    } catch (err) {
      if (isPopupBlockedError(err)) {
        setPopupBlocked(true);
        setErrorMsg('ポップアップがブロックされました。下の「リダイレクト方式で紐付け」をお試しください。');
      } else if (isPopupCancelledError(err)) {
        setErrorMsg('Google アカウントの選択がキャンセルされました。');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'アカウントの紐付けに失敗しました。');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchToExistingGoogle = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const next = await backend.completeAlreadyInUseSignIn(alreadyInUseError);
      setAlreadyInUseError(null);
      onOpenChange(false);
      await onGoogleAuthenticated(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '既存 Google アカウントでのログインに失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 p-5 text-xs">
      {errorMsg && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-board-danger-ink"
        >
          {errorMsg}
        </div>
      )}

      {auth.kind === 'guest' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border bg-surface-subtle p-3">
            <div className="flex items-center gap-2">
              <User className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="font-semibold text-foreground">ゲスト（未ログイン）</span>
            </div>
            <Badge variant="outline">端末内保存</Badge>
          </div>
          <p className="leading-relaxed text-muted-foreground">
            現在はブラウザ内のストレージにのみ保存されています。クラウド同期、新規スペースの共有、招待リンクの発行には Google ログインが必要です。匿名ログインは招待リンクからの参加時のみ利用できます。
          </p>
          <div className="space-y-2">
            <Button
              type="button"
              className="w-full"
              disabled={busy}
              onClick={() => void handleGoogleSignIn('popup')}
            >
              <LogIn />
              Google でログイン
            </Button>
            {popupBlocked && (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={busy}
                onClick={() => void handleGoogleSignIn('redirect')}
              >
                リダイレクト方式でログイン
              </Button>
            )}
          </div>
        </div>
      )}

      {auth.kind === 'anonymous' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg border bg-surface-subtle p-3">
            <div>
              <p className="font-semibold text-foreground">匿名ログイン</p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                UID: {shortId(auth.uid)}
              </p>
            </div>
            <Badge variant="warning">参加専用</Badge>
          </div>
          <p className="leading-relaxed text-muted-foreground">
            招待リンクからの閲覧・編集・一覧取得・退出ができます。新規スペースの作成と自分のスペースの共有には Google アカウントとの紐付けが必要です。
          </p>

          {alreadyInUseError !== null ? (
            <div
              role="region"
              aria-label="既存 Google アカウントの確認"
              className="space-y-2.5 rounded-lg border border-board-warning/50 bg-board-warning-subtle/60 p-3"
            >
              <div className="flex items-center gap-1.5 font-semibold text-board-warning">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>既存の Google アカウントが見つかりました</span>
              </div>
              <p className="leading-relaxed text-foreground">
                選択した Google アカウントはすでに登録済みです。そのアカウントでログインし直すと、端末内にある未取り込みスペースを取り込むかどうか選択できます。
              </p>
              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={busy}
                onClick={() => void handleSwitchToExistingGoogle()}
              >
                <LogIn />
                既存の Google アカウントでログインし直す
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                onClick={() => void handleLinkGoogle('popup')}
              >
                <Link />
                Google アカウントに紐付ける
              </Button>
              {popupBlocked && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void handleLinkGoogle('redirect')}
                >
                  リダイレクト方式で紐付け
                </Button>
              )}
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={onRequestSignOut}
          >
            <LogOut />
            ログアウト
          </Button>
        </div>
      )}

      {auth.kind === 'google' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-surface-subtle p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="size-4 shrink-0 text-board-success" aria-hidden="true" />
                <span className="truncate font-semibold text-foreground">
                  {auth.displayName || 'Google ログイン中'}
                </span>
              </div>
              {auth.email && (
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{auth.email}</p>
              )}
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                UID: {shortId(auth.uid)}
              </p>
            </div>
            <Badge variant="success">Google</Badge>
          </div>
          <p className="leading-relaxed text-muted-foreground">
            新規クラウドスペースの作成、招待リンクによる共有、端末間のリアルタイム同期が利用できます。
          </p>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={onRequestSignOut}
          >
            <LogOut />
            ログアウト
          </Button>
        </div>
      )}
    </div>
  );
}

export function AuthDialog({
  open,
  onOpenChange,
  backend,
  auth,
  onGoogleAuthenticated,
  onSignedOut,
}: AuthDialogProps) {
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const handleConfirmSignOut = async () => {
    setConfirmSignOut(false);
    await backend.signOut();
    onOpenChange(false);
    await onSignedOut();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md" aria-label="アカウント管理">
          <DialogHeader>
            <DialogTitle>アカウント・ログイン状態</DialogTitle>
            <DialogDescription>
              現在の利用状態とクラウド連携の切り替えを行います。
            </DialogDescription>
          </DialogHeader>

          {open && (
            <AuthDialogBody
              onOpenChange={onOpenChange}
              backend={backend}
              auth={auth}
              onGoogleAuthenticated={onGoogleAuthenticated}
              onRequestSignOut={() => setConfirmSignOut(true)}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmSignOut} onOpenChange={setConfirmSignOut}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ログアウトの確認</AlertDialogTitle>
            <AlertDialogDescription>
              ログアウトすると、共有端末保護のため端末内のクラウドキャッシュを削除してゲスト状態へ戻ります（端末内のゲストスペースはそのまま残ります）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>キャンセル</AlertDialogCancel>
            <AlertDialogAction variant="default" onClick={() => void handleConfirmSignOut()}>
              ログアウトする
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
