import { SiteFooter } from './SiteFooter';
import { SidebarToggle } from './SidebarToggle';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ReferencePageHeader } from './ReferencePageHeader';
import { SidebarFrame } from './SidebarFrame';
import { useCompactLayout } from './useCompactLayout';

export function ReferencePageShell({ current, sendReport, sidebar, sidebarLabel, children }: ComponentProps<typeof ReferencePageHeader> & {
  sidebar: ReactNode;
  sidebarLabel: string;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarId = useId();
  const sidebarHidden = useCompactLayout() && !sidebarOpen;

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <ReferencePageHeader current={current} sendReport={sendReport} />
      <div className="flex flex-1 flex-col md:flex-row">
        <SidebarToggle
          sidebarId={sidebarId}
          open={sidebarOpen}
          onClick={() => setSidebarOpen((open) => !open)}
          className="flex min-h-11 items-center justify-between gap-2 rounded-none border-b border-border bg-surface-chrome px-4 md:hidden"
        >
          {sidebarLabel}
        </SidebarToggle>
        <div
          data-state={sidebarOpen ? 'open' : 'closed'}
          className="reference-sidebar-motion border-border bg-surface-chrome max-md:border-b"
        >
          <SidebarFrame
            id={sidebarId}
            aria-label={sidebarLabel}
            open={!sidebarHidden}
            className="max-md:max-h-[60dvh] max-md:border-r-0 md:sticky md:top-0 md:max-h-dvh"
          >
            {sidebar}
          </SidebarFrame>
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      <SiteFooter />
    </div>
  );
}
