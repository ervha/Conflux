import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { ReferenceItemHeading } from '@/shell/ReferenceItemHeading';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { sitemapPages } from '@/sitePages';

export function SitemapPage() {
  return (
    <ReferencePageShell current="sitemap/" sidebarLabel="公開ページ" sidebar={
      <ReferenceSidebarNav label="公開ページ" links={sitemapPages.map(({ path, title }) => ({
        href: import.meta.env.BASE_URL + path,
        label: title,
        current: path === 'sitemap/' ? 'page' : undefined,
      }))} />
    }>
      <ReferencePageMain heading="サイトマップ">
        <ul className="max-w-3xl space-y-10">
          {sitemapPages.map(({ path, title, description }) => (
            <li key={path}>
              <ReferenceItemHeading level={2} description={description} heading={
                <a href={import.meta.env.BASE_URL + path} aria-current={path === 'sitemap/' ? 'page' : undefined} className="text-ring underline">
                  {title}
                </a>
              } />
            </li>
          ))}
        </ul>
      </ReferencePageMain>
    </ReferencePageShell>
  );
}
