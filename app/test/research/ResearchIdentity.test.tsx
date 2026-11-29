import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { ResearchPage } from '@/research/ResearchPage';

beforeEach(() => localStorage.clear());

it('初回に名前を保存し、再訪時は保存した名前を使う', () => {
  const { unmount } = render(<ResearchPage items={[]} />);
  expect(screen.getByRole('textbox', { name: '名前' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

  fireEvent.change(screen.getByRole('textbox', { name: '名前' }), { target: { value: ' 協力者A ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  unmount();

  render(<ResearchPage items={[]} />);
  expect(screen.queryByRole('textbox', { name: '名前' })).toBeNull();
  expect(screen.getByText('協力者A', { exact: true })).toBeInTheDocument();
});
