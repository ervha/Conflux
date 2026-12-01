import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { ReferenceLinkItem } from '@/shell/ReferenceLinkItem';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { sitemapPages } from '@/sitePages';
import { PageTelemetry } from '@/telemetry/PageTelemetry';

export function SitemapPage() {
  return (
    <ReferencePageShell current="sitemap/" sidebarLabel="公開ページ" sidebar={
      <ReferenceSidebarNav label="公開ページ" links={sitemapPages.map(({ path, title }) => ({
        href: import.meta.env.BASE_URL + path,
        label: title,
        current: path === 'sitemap/' ? 'page' : undefined,
      }))} />
    }>
      <PageTelemetry page="sitemap" />
      <ReferencePageMain heading="サイトマップ">
        <ul className="reference-stack">
          {sitemapPages.map(({ path, title, description }) => (
            <ReferenceLinkItem
              key={path}
              href={import.meta.env.BASE_URL + path}
              current={path === 'sitemap/' ? 'page' : undefined}
              heading={title}
              description={description}
            />
          ))}
        </ul>
      </ReferencePageMain>
    </ReferencePageShell>
  );
}
