import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { ResearchIdentity } from '@/research/ResearchIdentity';

beforeEach(() => localStorage.clear());

it('未保存時に入力を求め、再訪時は保存した名前で下書きを作れる', () => {
  const { unmount } = render(<ResearchIdentity />);
  expect(screen.getByRole('textbox', { name: '名前' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

  fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: ' 協力者A ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  unmount();

  const revisited = render(<ResearchIdentity />);
  expect(screen.queryByRole('textbox', { name: '名前' })).toBeNull();
  expect(screen.getByText('協力者A', { exact: true })).toBeInTheDocument();

  fireEvent.click(screen.getByText('担当表明・結果記録の下書き'));
  fireEvent.change(screen.getByLabelText('調査項目 ID'), { target: { value: 'R-0001' } });
  expect(screen.getByLabelText('下書き')).toHaveValue('調査項目 ID：R-0001\n担当者：協力者A');
  fireEvent.change(screen.getByLabelText('記録での役割'), { target: { value: '検証者' } });
  expect(screen.getByLabelText('下書き')).toHaveValue('調査項目 ID：R-0001\n検証者：協力者A');

  fireEvent.click(screen.getByRole('button', { name: '名前を変更' }));
  expect(screen.getByRole('textbox', { name: '名前' })).toHaveValue('協力者A');
  fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: '協力者B' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  expect(screen.getByLabelText('下書き')).toHaveValue('調査項目 ID：R-0001\n検証者：協力者B');

  revisited.unmount();
  render(<ResearchIdentity />);
  expect(screen.queryByRole('textbox', { name: '名前' })).toBeNull();
  expect(screen.getByText('協力者B', { exact: true })).toBeInTheDocument();
});
