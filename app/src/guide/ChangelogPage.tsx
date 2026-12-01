import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { emptyReleaseHistoryMessage, type ReleaseEntry } from './releaseHistory';
import { ReferencePageShell } from '@/shell/ReferencePageShell';

import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';

export function ChangelogPage({ entries }: { entries: readonly ReleaseEntry[] }) {
  return (
    <ReferencePageShell current="changelog/" sidebarLabel="版の一覧" sidebar={
      <ReferenceSidebarNav
        label="版の一覧"
        trackSections
        monospace
        links={entries.map(({ version }) => ({ href: `#version-${version}`, label: version }))}
      />
    }>
      <PageTelemetry page="changelog" />
      <ReferencePageMain heading="更新履歴">
        {entries.length === 0 ? <p>{emptyReleaseHistoryMessage}</p> : (
          <table aria-label="更新履歴" className="w-full border-collapse wrap-anywhere bg-card text-left text-sm [&_td]:border-b [&_td]:border-border [&_td]:p-2 [&_td]:align-top [&_th]:border-b [&_th]:border-border [&_th]:p-2">
            <thead className="bg-surface-subtle">
              <tr><th scope="col" className="whitespace-nowrap">バージョン</th><th scope="col">日付</th><th scope="col">変更の要約</th></tr>
            </thead>
            <tbody>
              {entries.map(({ version, date, summary }) => (
                <tr key={version} id={`version-${version}`}>
                  <td className="font-mono">{version}</td>
                  <td className="font-mono whitespace-nowrap"><time dateTime={date}>{date}</time></td>
                  <td><ul className="space-y-1 text-pretty">{summary.map((item, index) => <li key={index}>{item}</li>)}</ul></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ReferencePageMain>
    </ReferencePageShell>
  );
}
