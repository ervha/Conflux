import { emptyReleaseHistoryMessage, type ReleaseEntry } from './releaseHistory';
import { ReferencePageHeader } from '@/shell/ReferencePageHeader';

export function ChangelogPage({ entries }: { entries: readonly ReleaseEntry[] }) {
  return (
    <div className="min-h-dvh bg-cat-bg text-cat-fg">
      <ReferencePageHeader current="changelog/" />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="mb-6 text-2xl font-bold sm:text-3xl">更新履歴</h1>
        {entries.length === 0 ? <p>{emptyReleaseHistoryMessage}</p> : (
          <table aria-label="更新履歴" className="w-full bg-cat-surface text-left text-sm [&_td]:border-b [&_td]:border-cat-border [&_td]:p-2 [&_td]:align-top [&_th]:border-b [&_th]:border-cat-border [&_th]:p-2">
            <thead className="bg-cat-surface-subtle">
              <tr><th scope="col">バージョン</th><th scope="col">日付</th><th scope="col">変更の要約</th></tr>
            </thead>
            <tbody>
              {entries.map(({ version, date, summary }) => (
                <tr key={version}>
                  <td className="font-mono">{version}</td>
                  <td className="font-mono"><time dateTime={date}>{date}</time></td>
                  <td><ul>{summary.map((item, index) => <li key={index}>{item}</li>)}</ul></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </div>
  );
}
