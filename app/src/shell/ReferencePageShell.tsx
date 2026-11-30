import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { ReferencePageHeader } from './ReferencePageHeader';
import { SidebarFrame } from './SidebarFrame';

export function ReferencePageShell({ current, sendReport, sidebar, sidebarLabel, children }: ComponentProps<typeof ReferencePageHeader> & {
  sidebar: ReactNode;
  sidebarLabel: string;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarId = useId();

  return (
    <div className="flex min-h-dvh flex-col">
      <ReferencePageHeader current={current} sendReport={sendReport} />
      <div className="flex flex-1 flex-col md:flex-row">
        <button
          type="button"
          aria-controls={sidebarId}
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((open) => !open)}
          className="flex min-h-11 items-center justify-between gap-2 border-b bg-surface-chrome px-4 text-sm font-medium md:hidden"
        >
          {sidebarLabel}
          <ChevronDown aria-hidden="true" className={`size-4 ${sidebarOpen ? 'rotate-180' : ''}`} />
        </button>
        <div className={`${sidebarOpen ? 'block' : 'hidden'} md:block md:border-r md:bg-surface-chrome`}>
          <SidebarFrame
            id={sidebarId}
            aria-label={sidebarLabel}
            className="max-md:max-h-[60dvh] max-md:border-b md:sticky md:top-0 md:max-h-dvh md:border-r-0"
          >
            {sidebar}
          </SidebarFrame>
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
