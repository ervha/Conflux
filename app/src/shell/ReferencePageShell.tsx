import { Button } from '@/components/ui/button';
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
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <ReferencePageHeader current={current} sendReport={sendReport} />
      <div className="flex flex-1 flex-col md:flex-row">
        <Button
          type="button"
          variant="ghost"
          aria-controls={sidebarId}
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((open) => !open)}
          className="flex min-h-11 items-center justify-between gap-2 rounded-none border-b border-border bg-surface-chrome px-4 md:hidden"
        >
          {sidebarLabel}
          <ChevronDown aria-hidden="true" className={`size-4 ${sidebarOpen ? 'rotate-180' : ''}`} />
        </Button>
        <div className={`${sidebarOpen ? 'block' : 'hidden'} md:block md:border-r md:border-border md:bg-surface-chrome`}>
          <SidebarFrame
            id={sidebarId}
            aria-label={sidebarLabel}
            className="max-md:max-h-[60dvh] max-md:w-full! max-md:border-r-0 max-md:border-b max-md:border-border md:sticky md:top-0 md:max-h-dvh md:border-r-0"
          >
            {sidebar}
          </SidebarFrame>
        </div>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
