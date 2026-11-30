import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';

export type SidebarLink = {
  href: string;
  label: ReactNode;
  current?: ComponentProps<'a'>['aria-current'];
  detail?: ReactNode;
  children?: readonly SidebarLink[];
};

export function SidebarLinkList({ links, activeSection, monospace = false, nested = false }: {
  links: readonly SidebarLink[];
  activeSection?: SidebarLink;
  monospace?: boolean;
  nested?: boolean;
}) {
  return (
    <ul className={nested ? 'mt-1 space-y-0.5 border-s border-border ps-2.5' : 'space-y-0.5'}>
      {links.map((link) => {
        const { href, label, detail, children } = link;
        const current = link === activeSection ? 'location' : link.current;
        return (
          <li key={href}>
            <a href={href} aria-current={current} className={cn(
              'block rounded-sm border-s-2 border-transparent px-2 py-1.5 text-foreground hover:bg-surface-subtle',
              (current === 'location' || current === 'page') && 'border-ring bg-surface-subtle font-semibold',
              monospace && 'font-mono',
              detail && 'flex items-center justify-between gap-2',
            )}>
              {label}
              {detail}
            </a>
            {children && <SidebarLinkList links={children} activeSection={activeSection} nested />}
          </li>
        );
      })}
    </ul>
  );
}
