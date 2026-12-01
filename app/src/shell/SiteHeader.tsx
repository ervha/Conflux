import { Check, Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SettingsDialog, type SettingsDialogProps } from '@/settings';
import { ReportDialog } from '@/reports/ReportDialog';
import type { SendReport } from '@/reports/reportDraft';
import { TelemetryNotice } from '@/telemetry/TelemetryNotice';
import { ThemeSelect } from '@/theme/ThemeSelect';
import { sitePages, type SitePage } from '@/sitePages';
import { useCompactLayout } from './useCompactLayout';

const headerPages = sitePages.filter((page) => page.showInHeader);

function headerLinkProps(path: SitePage, current: SitePage) {
  const opensInNewTab = current === '' && path === 'help/';
  return {
    href: import.meta.env.BASE_URL + path,
    target: opensInNewTab ? '_blank' : undefined,
    rel: opensInNewTab ? 'noopener' : undefined,
    'aria-current': path === current ? ('page' as const) : undefined,
  };
}

function MobileHeaderNav({ current }: { current: SitePage }) {
  return (
    <nav aria-label="Conflux" className="shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            aria-label="ページメニュー"
            title="ページメニュー"
          >
            <Menu aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {headerPages.map(({ path, title }) => {
            const isCurrent = path === current;
            return (
              <DropdownMenuItem
                asChild
                key={path}
                className="cursor-pointer aria-[current=page]:bg-accent aria-[current=page]:font-semibold"
              >
                <a {...headerLinkProps(path, current)}>
                  <span className="flex-1">{title}</span>
                  {isCurrent && <Check aria-hidden="true" className="text-foreground" />}
                </a>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

export function SiteHeader({ current, sendReport, settings, showTelemetryNotice = true }: {
  current: SitePage;
  sendReport?: SendReport;
  settings: SettingsDialogProps;
  showTelemetryNotice?: boolean;
}) {
  const Brand = current === '' ? 'h1' : 'span';
  const compact = useCompactLayout();

  return (
    <header aria-label="Conflux" className="site-header shrink-0 border-b bg-surface-chrome text-foreground">
      <div className="flex min-h-14 items-center gap-x-2">
        <Brand className="flex min-h-12 shrink-0 items-center gap-1.5 text-sm font-semibold tracking-tight sm:text-base md:me-1">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none">
            <rect x="2" y="2" width="20" height="20" rx="4" className="fill-secondary stroke-border-strong" strokeWidth="1.5" />
            <path d="M7 8.5H11.5L12.5 15.5H17" className="stroke-muted-foreground" strokeWidth="1.5" />
            <circle cx="7" cy="8.5" r="2" fill="#06b6d4" />
            <circle cx="17" cy="15.5" r="2" fill="#10b981" />
          </svg>
          Conflux
        </Brand>
        <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
          {compact ? (
            <MobileHeaderNav current={current} />
          ) : (
            <nav aria-label="Conflux" className="flex shrink-0 gap-1 md:min-w-0 md:shrink md:flex-wrap">
              {headerPages.map(({ path, title }) => (
                <Button asChild key={path} variant="ghost" size="sm" className="min-h-10 max-md:px-2.5">
                  <a
                    {...headerLinkProps(path, current)}
                    className="aria-[current=page]:bg-accent aria-[current=page]:font-semibold"
                  >
                    {title}
                  </a>
                </Button>
              ))}
            </nav>
          )}
          <div className="ms-auto min-w-0 md:shrink-0">
            <ThemeSelect
              value={settings.themePreference}
              onChange={settings.onChangeThemePreference}
              className="h-10"
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <ReportDialog sendReport={sendReport} />
          <SettingsDialog {...settings} />
        </div>
      </div>
      <TelemetryNotice eligible={showTelemetryNotice} openSettings={() => settings.onOpenChange(true)} />
    </header>
  );
}
