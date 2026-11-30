import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthDialog } from '@/auth';
import { LocalPreviewBackend } from '@/backend';
import type { EmailAuth } from '@/data/emailAuth';

function openDialog(initialAuth: 'guest' | 'anonymous', overrides: Partial<EmailAuth> = {}) {
  const backend = Object.assign(new LocalPreviewBackend({ initialAuth }), {
    emailAuth: {
      signIn: vi.fn(),
      register: vi.fn(),
      resetPassword: vi.fn(),
      resendVerification: vi.fn(),
      refresh: vi.fn(),
      ...overrides,
    },
  });
  const onOpenChange = vi.fn();
  render(<AuthDialog open backend={backend} auth={backend.getAuth()}
    onOpenChange={onOpenChange} onAuthenticated={vi.fn()} onSignedOut={vi.fn()} />);
  return { backend, onOpenChange };
}

function enterEmail() {
  fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'user@example.test' } });
}

describe('AuthDialog のメール認証', () => {
  it('引き継ぎの失敗時に Firebase のエラー詳細を表示せず、匿名セッションを維持する', async () => {
    const register = vi.fn().mockRejectedValue(new Error('auth/email-already-in-use'));
    const { backend, onOpenChange } = openDialog('anonymous', { register });
    enterEmail();
    fireEvent.change(screen.getByLabelText('パスワード'), { target: { value: 'password-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'メールアドレスで引き継ぐ' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('別のメールアドレス');
    expect(alert).toHaveTextContent('ログアウトしてからログイン');
    expect(alert).not.toHaveTextContent('auth/email-already-in-use');
    expect(register).toHaveBeenCalledWith({ email: 'user@example.test', password: 'password-123' });
    expect(backend.getAuth().kind).toBe('anonymous');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('再設定リクエストの結果に登録の有無を表示しない', async () => {
    const resetPassword = vi.fn().mockResolvedValue(undefined);
    openDialog('guest', { resetPassword });
    fireEvent.click(screen.getByRole('button', { name: 'パスワードを忘れた場合' }));
    enterEmail();
    expect(screen.queryByLabelText('パスワード')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '再設定メールを送る' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'パスワードを再設定できるアカウントには、再設定メールが届きます。',
    );
    expect(resetPassword).toHaveBeenCalledWith('user@example.test');
  });
});
