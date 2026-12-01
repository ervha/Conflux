// 招待リンク（/invite または ?view=invite）から共有スペースへ参加する専用画面（P12・P14・J3）。
import { AlertCircle, AlertTriangle, ArrowLeft, Link2, LogIn, UserCheck } from 'lucide-react';
import { useState } from 'react';
import type { AppBackend } from '@/backend';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { isPopupBlockedError, isPopupCancelledError, type AuthState } from '@/data';
import type { InviteParams } from '@/routing';
import { recordTelemetryEvent } from '@/telemetry/browser';

export interface InviteJoinViewProps {
  readonly backend: AppBackend;
  readonly auth: AuthState;
  readonly invite: InviteParams;
  readonly onJoined: (spaceId: string) => Promise<void> | void;
  readonly onCancel: () => void;
}

function shortId(id: string): string {
  if (id.length <= 18) return id;
  return `${id.slice(0, 8)}…${id.slice(-6)}`;
}

export function InviteJoinView({
  backend,
  auth,
  invite,
  onJoined,
  onCancel,
}: InviteJoinViewProps) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [alreadyInUseError, setAlreadyInUseError] = useState<unknown | null>(null);

  const roleLabel = invite.role === 'editor' ? '編集者 (閲覧と編集)' : '閲覧者 (読み取り専用)';

  const performJoin = async () => {
    await backend.joinWithInvite(invite.spaceId, invite.token, invite.role);
    recordTelemetryEvent('share_invite_join');
    await onJoined(invite.spaceId);
  };

  const handleJoinAsCurrent = async () => {
    setBusy(true);
    setErrorMsg(null);
    setAlreadyInUseError(null);
    try {
      await performJoin();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '招待の参加処理に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinAnonymously = async () => {
    setBusy(true);
    setErrorMsg(null);
    setAlreadyInUseError(null);
    try {
      await backend.signInAnonymously();
      recordTelemetryEvent('auth_login_anonymous');
      await performJoin();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匿名ログインまたは参加に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleAndJoin = async (method: 'popup' | 'redirect') => {
    setBusy(true);
    setErrorMsg(null);
    setPopupBlocked(false);
    setAlreadyInUseError(null);
    try {
      if (auth.kind === 'anonymous') {
        const res = await backend.linkAnonymousWithGoogle(method);
        if (!res) return;
        if (res.status === 'already-in-use') {
          setAlreadyInUseError(res.error);
          return;
        }
        recordTelemetryEvent('auth_login_google');
      } else if (auth.kind === 'guest') {
        const next = await backend.signInWithGoogle(method);
        if (!next) return;
        recordTelemetryEvent('auth_login_google');
      }
      await performJoin();
    } catch (err) {
      if (isPopupBlockedError(err)) {
        setPopupBlocked(true);
        setErrorMsg('ポップアップがブロックされました。下の「リダイレクト方式で Google ログイン」をお試しください。');
      } else if (isPopupCancelledError(err)) {
        setErrorMsg('Google ログインがキャンセルされました。');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google ログインまたは参加に失敗しました。');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchToExistingGoogleAndJoin = async () => {
    if (alreadyInUseError === null) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await backend.completeAlreadyInUseSignIn(alreadyInUseError);
      recordTelemetryEvent('auth_login_google');
      setAlreadyInUseError(null);
      await performJoin();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '既存 Google アカウントでのログインまたは参加に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="invite-sheet flex flex-1 items-center justify-center bg-surface-base md:p-4">
      <Card className="w-full gap-0 overflow-hidden py-0 max-md:min-h-[calc(100dvh-var(--safe-top)-var(--safe-bottom))] max-md:rounded-none max-md:border-0 md:max-w-md md:shadow-sm">
        <CardHeader className="border-b bg-surface-chrome px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="size-4 text-board-info" aria-hidden="true" />
              <CardTitle className="text-base">スペースへの招待</CardTitle>
            </div>
            <Badge variant={invite.role === 'editor' ? 'info' : 'secondary'}>
              {roleLabel}
            </Badge>
          </div>
          <CardDescription className="mt-1 text-xs">
            共有スペースへ参加して回路の確認や共同編集を行います。
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 p-5 text-xs">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-md border bg-surface-subtle p-3">
            <dt className="text-muted-foreground">スペース ID</dt>
            <dd className="font-mono text-foreground" title={invite.spaceId}>
              {shortId(invite.spaceId)}
            </dd>
            <dt className="text-muted-foreground">招待トークン</dt>
            <dd className="font-mono text-foreground">{shortId(invite.token)}</dd>
            <dt className="text-muted-foreground">現在のログイン</dt>
            <dd className="text-foreground">
              {auth.kind === 'guest'
                ? 'ゲスト (未ログイン)'
                : auth.kind === 'anonymous'
                  ? `匿名ログイン (${shortId(auth.uid)})`
                  : auth.kind === 'google'
                    ? `Google (${auth.displayName ?? shortId(auth.uid)})`
                    : 'メールログイン'}
            </dd>
          </dl>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-board-danger-subtle p-3 text-board-danger-ink"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <div className="space-y-2">
            {auth.kind === 'guest' && (
              <>
                <Button
                  type="button"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void handleGoogleAndJoin('popup')}
                >
                  <LogIn />
                  Google でログインして参加
                </Button>
                {popupBlocked && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    disabled={busy}
                    onClick={() => void handleGoogleAndJoin('redirect')}
                  >
                    リダイレクト方式で Google ログイン
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void handleJoinAnonymously()}
                >
                  <UserCheck />
                  匿名で参加する（ログイン不要）
                </Button>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  匿名ログインは招待リンクからの参加（閲覧・編集）専用です。新規スペースを作成するには Google ログインまたはメールアドレスの確認が必要です。
                </p>
              </>
            )}

            {auth.kind === 'anonymous' && (
              <>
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
                      選択した Google アカウントはすでに登録済みです。そのアカウントでログインし直してこのスペースへ参加できます（端末内データの取り込みも参加後に確認できます）。
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleSwitchToExistingGoogleAndJoin()}
                    >
                      <LogIn />
                      既存の Google アカウントでログインして参加
                    </Button>
                  </div>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleGoogleAndJoin('popup')}
                    >
                      <LogIn />
                      Google アカウントに紐付けて参加
                    </Button>
                    {popupBlocked && (
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full"
                        disabled={busy}
                        onClick={() => void handleGoogleAndJoin('redirect')}
                      >
                        リダイレクト方式で紐付け
                      </Button>
                    )}
                  </>
                )}
                <Button
                  type="button"
                  variant={alreadyInUseError !== null ? 'outline' : 'default'}
                  className="w-full"
                  disabled={busy}
                  onClick={() => void handleJoinAsCurrent()}
                >
                  <UserCheck />
                  このまま参加する（匿名）
                </Button>
              </>
            )}

            {(auth.kind === 'google' || auth.kind === 'email') && (
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                onClick={() => void handleJoinAsCurrent()}
              >
                <Link2 />
                このスペースに参加する
              </Button>
            )}
          </div>
        </CardContent>

        <CardFooter className="border-t bg-surface-subtle/60 px-5 py-3">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
            <ArrowLeft />
            エディタへ戻る
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
