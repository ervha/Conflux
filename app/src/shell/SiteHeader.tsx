import { Button } from '@/components/ui/button';
import { SettingsDialog, type SettingsDialogProps } from '@/settings';
import { ReportDialog } from '@/reports/ReportDialog';
import type { SendReport } from '@/reports/reportDraft';
import { ThemeSelect } from '@/theme/ThemeSelect';

import { sitePages, type SitePage } from '@/sitePages';

const headerPages = sitePages.filter((page) => page.showInHeader);

export function SiteHeader({ current, sendReport, settings }: {
  current: SitePage;
  sendReport?: SendReport;
  settings: SettingsDialogProps;
}) {
  const Brand = current === '' ? 'h1' : 'span';

  return (
    <header aria-label="Conflux" className="site-header shrink-0 border-b bg-surface-chrome text-foreground">
      <div className="grid min-h-14 grid-cols-[1fr_auto] items-center gap-x-2 md:flex md:gap-x-3">
        <Brand className="flex min-h-12 items-center gap-1.5 text-sm font-semibold tracking-tight sm:text-base">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none">
            <rect x="2" y="2" width="20" height="20" rx="4" className="fill-secondary stroke-border-strong" strokeWidth="1.5" />
            <path d="M7 8.5H11.5L12.5 15.5H17" className="stroke-muted-foreground" strokeWidth="1.5" />
            <circle cx="7" cy="8.5" r="2" fill="#06b6d4" />
            <circle cx="17" cy="15.5" r="2" fill="#10b981" />
          </svg>
          Conflux
        </Brand>
        <nav aria-label="Conflux" className="col-span-2 row-start-2 flex flex-wrap gap-1 pb-1 md:pb-0">
          {headerPages.map(({ path, title }) => {
            const opensInNewTab = current === '' && path === 'help/';
            return (
              <Button asChild key={path} variant="ghost" size="sm" className="min-h-10 max-md:px-2.5">
                <a
                  href={import.meta.env.BASE_URL + path}
                  target={opensInNewTab ? '_blank' : undefined}
                  rel={opensInNewTab ? 'noopener' : undefined}
                  aria-current={path === current ? 'page' : undefined}
                  className="aria-[current=page]:bg-accent aria-[current=page]:font-semibold"
                >
                  {title}
                </a>
              </Button>
            );
          })}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center gap-1.5 md:ms-auto sm:gap-2">
          <ThemeSelect
            value={settings.themePreference}
            onChange={settings.onChangeThemePreference}
            className="h-10"
          />
          <ReportDialog sendReport={sendReport} />
          <SettingsDialog {...settings} />
        </div>
      </div>
    </header>
  );
}
