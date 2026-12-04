import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PrivacyPage } from '@/guide/PrivacyPage';
import { TermsPage } from '@/guide/TermsPage';

it.each([
  { Page: PrivacyPage, title: 'プライバシーポリシー', section: '取得する情報と利用目的', updated: '2026年12月4日' },
  { Page: TermsPage, title: '利用規約', section: '第4条（禁止事項）', updated: '2026年12月1日' },
])('$title の本文と目次を表示する', ({ Page, title, section, updated }) => {
  render(<Page />);
  expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
  const heading = screen.getByRole('heading', { level: 2, name: section });
  expect(within(screen.getByRole('navigation', { name: '目次' })).getByRole('link', { name: section }))
    .toHaveAttribute('href', `#${heading.id}`);
  expect(screen.getByText('施行日: 2026年12月1日')).toBeInTheDocument();
  expect(screen.getByText(`最終更新日: ${updated}`)).toBeInTheDocument();
  const footer = screen.getByRole('contentinfo');
  expect(within(footer).getByRole('link', { name: 'プライバシーポリシー' })).toHaveAttribute('href', '/privacy/');
  expect(within(footer).getByRole('link', { name: '利用規約' })).toHaveAttribute('href', '/terms/');
});
