import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { EmailCredentials } from '@/data/emailAuth';

type EmailAction = 'sign-in' | 'register' | 'reset';

const labels = {
  'sign-in': 'メールでログイン',
  register: '新規登録',
  reset: '再設定メールを送る',
} satisfies Record<EmailAction, string>;

export function EmailAuthForm({
  anonymous,
  busy,
  onSubmit,
}: {
  readonly anonymous: boolean;
  readonly busy: boolean;
  readonly onSubmit: (action: EmailAction, credentials: EmailCredentials) => Promise<void>;
}) {
  const [action, setAction] = useState<EmailAction>('sign-in');
  const [email, setEmail] = useState('');
  const mode = anonymous ? 'register' : action;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void onSubmit(mode, { email: email.trim(), password: String(values.get('password') ?? '') });
  }

  return (
    <form onSubmit={submit} className="space-y-2.5 rounded-lg border bg-surface-subtle p-3">
      <label className="block space-y-1 font-medium">
        <span>メールアドレス</span>
        <Input type="email" name="email" autoComplete="email" required
          value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} />
      </label>
      {mode !== 'reset' && (
        <label className="block space-y-1 font-medium">
          <span>パスワード</span>
          <Input key={mode} type="password" name="password" required disabled={busy}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
        </label>
      )}
      <Button type="submit" variant="outline" className="w-full" disabled={busy}>
        {anonymous ? 'メールアドレスで引き継ぐ' : labels[mode]}
      </Button>
      {!anonymous && (
        <div className="flex flex-wrap gap-1">
          {mode !== 'sign-in' && (
            <Button type="button" variant="ghost" size="sm" disabled={busy}
              onClick={() => setAction('sign-in')}>ログインに戻る</Button>
          )}
          {mode === 'sign-in' && (
            <>
              <Button type="button" variant="ghost" size="sm" disabled={busy}
                onClick={() => setAction('register')}>新規登録</Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy}
                onClick={() => setAction('reset')}>パスワードを忘れた場合</Button>
            </>
          )}
        </div>
      )}
    </form>
  );
}
