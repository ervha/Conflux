import { Button } from '@/components/ui/button';

export interface ResearchAccountControlsProps {
  readonly isAdmin: boolean;
  readonly pending: boolean;
  readonly error: string;
  readonly onSwitchAccount: () => void;
}

/** 調査ページの管理者サインイン／サインアウト操作と認証エラー表示。 */
export function ResearchAccountControls({
  isAdmin,
  pending,
  error,
  onSwitchAccount,
}: ResearchAccountControlsProps) {
  return (
    <div className="grid gap-3 text-sm">
      <p className="leading-relaxed text-muted-foreground">
        {isAdmin
          ? '現在は管理者アカウントでサインインしています。調査記録の閲覧と担当表明の取り消しを行えます。'
          : '管理者権限のある Google アカウントでサインインすると、調査記録の担当表明を取り消せます。'}
      </p>
      <Button type="button" variant="outline" className="min-h-10 w-full" disabled={pending} onClick={onSwitchAccount}>
        {isAdmin ? '管理者からサインアウト' : '管理者として Google でサインイン'}
      </Button>
      {error && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-board-danger-subtle px-3 py-2 text-board-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
