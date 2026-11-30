import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LocalPreviewBackend } from '@/backend';
import { ResearchPage } from '@/research/ResearchPage';
import { SettingsDialog } from '@/settings';

function openReport() {
  fireEvent.click(screen.getByRole('button', { name: '問題を報告' }));
  return within(screen.getByRole('dialog', { name: '問題を報告' }));
}

it('ゲストの設定画面から報告し、送信完了を確認して設定へ戻れる', async () => {
  const sendReport = vi.fn().mockResolvedValue(undefined);
  const backend = Object.assign(new LocalPreviewBackend(), { sendReport });
  try {
    render(<SettingsDialog open onOpenChange={() => {}} backend={backend} auth={{ kind: 'guest' }}
      themePreference="system" onChangeThemePreference={() => {}} />);
    const report = openReport();

    expect(report.getByText(/報告には返信できません/)).toBeVisible();
    fireEvent.change(report.getByRole('textbox', { name: '件名' }), { target: { value: '  表示の不具合  ' } });
    fireEvent.change(report.getByRole('textbox', { name: '内容' }), { target: { value: '一覧が\n更新されません。' } });
    fireEvent.click(report.getByRole('button', { name: '送信' }));

    expect(await report.findByText('報告を送信しました。')).toHaveAttribute('role', 'status');
    expect(sendReport).toHaveBeenCalledExactlyOnceWith({ subject: '表示の不具合', content: '一覧が\n更新されません。' });
    fireEvent.click(report.getByRole('button', { name: 'フォームを閉じる' }));
    expect(screen.getByRole('dialog', { name: '設定' })).toBeVisible();

    expect(openReport().getByRole('textbox', { name: '件名' })).toHaveValue('');
  } finally {
    await backend.dispose();
  }
});

it('調査一覧から報告し、空白だけの入力を拒否して、失敗後は入力を保ったまま再送できる', async () => {
  const sendReport = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  render(<ResearchPage items={[]} sendReport={sendReport} />);
  const report = openReport();
  const subject = report.getByRole('textbox', { name: '件名' });
  const content = report.getByRole('textbox', { name: '内容' });
  fireEvent.change(subject, { target: { value: '　 ' } });
  fireEvent.change(content, { target: { value: '調査結果の誤記' } });
  fireEvent.click(report.getByRole('button', { name: '送信' }));
  expect(report.getByRole('alert')).toHaveTextContent('件名と内容を入力してください。');
  expect(sendReport).not.toHaveBeenCalled();

  fireEvent.change(subject, { target: { value: '調査結果' } });
  fireEvent.click(report.getByRole('button', { name: '送信' }));
  expect(await report.findByRole('alert')).toHaveTextContent('送信できませんでした。');
  expect(subject).toHaveValue('調査結果');
  expect(content).toHaveValue('調査結果の誤記');

  fireEvent.click(report.getByRole('button', { name: '送信' }));
  expect(await report.findByText('報告を送信しました。')).toHaveAttribute('role', 'status');
  expect(sendReport).toHaveBeenLastCalledWith({ subject: '調査結果', content: '調査結果の誤記' });
});
