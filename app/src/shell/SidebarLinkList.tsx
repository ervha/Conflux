import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export type SidebarLink = {
  href: string;
  label: ReactNode;
  current?: ComponentProps<'a'>['aria-current'];
  detail?: ReactNode;
  children?: readonly SidebarLink[];
};

export function SidebarLinkList({ links, monospace = false, nested = false }: {
  links: readonly SidebarLink[];
  monospace?: boolean;
  nested?: boolean;
}) {
  return (
    <ul className={nested ? 'mt-1 space-y-0.5 border-s border-border ps-2.5' : 'space-y-2'}>
      {links.map(({ href, label, current, detail, children }) => (
        <li key={href}>
          <a href={href} aria-current={current} className={cn(
            'block py-0.5 text-ring underline',
            monospace && 'font-mono',
            detail && 'flex items-center justify-between gap-2',
          )}>
            {label}
            {detail}
          </a>
          {children && <SidebarLinkList links={children} nested />}
        </li>
      ))}
    </ul>
  );
}
