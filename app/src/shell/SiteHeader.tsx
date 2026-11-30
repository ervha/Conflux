import { SettingsDialog, type SettingsDialogProps } from '@/settings';
import { ReportDialog } from '@/reports/ReportDialog';
import type { SendReport } from '@/reports/reportDraft';
import { ThemeSelect } from '@/theme/ThemeSelect';

const pages = [
  { path: '', label: 'エディタ' },
  { path: 'parts/', label: 'パーツ仕様一覧' },
  { path: 'help/', label: 'ヘルプ' },
] as const;

export type SitePage = (typeof pages)[number]['path'] | 'changelog/' | 'research/';

export function SiteHeader({ current, sendReport, settings }: {
  current: SitePage;
  sendReport?: SendReport;
  settings: SettingsDialogProps;
}) {
  const Brand = current === '' ? 'h1' : 'span';

  return (
    <header aria-label="Conflux" className="site-header shrink-0 border-b bg-surface-chrome text-foreground">
      <div className="grid min-h-14 grid-cols-[1fr_auto] items-center gap-x-2 md:flex md:gap-x-4">
        <Brand className="flex min-h-12 items-center gap-1.5 text-sm font-semibold tracking-tight sm:text-base">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none">
            <rect x="2" y="2" width="20" height="20" rx="4" className="fill-secondary stroke-border-strong" strokeWidth="1.5" />
            <path d="M7 8.5H11.5L12.5 15.5H17" className="stroke-muted-foreground" strokeWidth="1.5" />
            <circle cx="7" cy="8.5" r="2" fill="#06b6d4" />
            <circle cx="17" cy="15.5" r="2" fill="#10b981" />
          </svg>
          Conflux
        </Brand>
        <nav aria-label="Conflux" className="col-span-2 row-start-2 flex flex-wrap gap-x-3 text-sm sm:gap-x-4">
          {pages.map(({ path, label }) => (
            <a
              key={path}
              href={import.meta.env.BASE_URL + path}
              aria-current={path === current ? 'page' : undefined}
              className="inline-flex min-h-10 items-center rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:font-semibold aria-[current=page]:underline"
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center gap-1.5 md:ms-auto sm:gap-2">
          <ThemeSelect
            value={settings.themePreference}
            onChange={settings.onChangeThemePreference}
            className="h-10 rounded-md border border-input bg-background px-1.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          />
          <ReportDialog sendReport={sendReport} />
          <SettingsDialog {...settings} />
        </div>
      </div>
    </header>
  );
}
