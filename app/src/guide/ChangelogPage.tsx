import { emptyReleaseHistoryMessage, type ReleaseEntry } from './releaseHistory';
import { ReferencePageShell } from '@/shell/ReferencePageShell';

export function ChangelogPage({ entries }: { entries: readonly ReleaseEntry[] }) {
  return (
    <div className="min-h-dvh bg-cat-bg text-cat-fg">
      <ReferencePageShell current="changelog/" sidebarLabel="版の一覧" sidebar={
        <nav aria-label="版の一覧" className="text-sm">
          <ul className="space-y-2">
            {entries.map(({ version }) => (
              <li key={version}>
                <a href={`#version-${version}`} className="font-mono text-cat-accent underline">{version}</a>
              </li>
            ))}
          </ul>
        </nav>
      }>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <h1 className="mb-6 text-2xl font-bold sm:text-3xl">更新履歴</h1>
          {entries.length === 0 ? <p>{emptyReleaseHistoryMessage}</p> : (
            <table aria-label="更新履歴" className="w-full wrap-anywhere bg-cat-surface text-left text-sm [&_td]:border-b [&_td]:border-cat-border [&_td]:p-2 [&_td]:align-top [&_th]:border-b [&_th]:border-cat-border [&_th]:p-2">
              <thead className="bg-cat-surface-subtle">
                <tr><th scope="col">バージョン</th><th scope="col">日付</th><th scope="col">変更の要約</th></tr>
              </thead>
              <tbody>
                {entries.map(({ version, date, summary }) => (
                  <tr key={version} id={`version-${version}`}>
                    <td className="font-mono">{version}</td>
                    <td className="font-mono"><time dateTime={date}>{date}</time></td>
                    <td><ul>{summary.map((item, index) => <li key={index}>{item}</li>)}</ul></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </main>
      </ReferencePageShell>
    </div>
  );
}
