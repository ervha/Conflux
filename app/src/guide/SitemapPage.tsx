import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { ReferenceSectionHeading } from '@/shell/ReferenceSectionHeading';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { sitemapPages } from '@/sitePages';

export function SitemapPage() {
  return (
    <ReferencePageShell current="sitemap/" sidebarLabel="公開ページ" sidebar={
      <ReferenceSidebarNav label="公開ページ">
        {sitemapPages.map(({ path, title }) => (
          <li key={path}>
            <a href={import.meta.env.BASE_URL + path} aria-current={path === 'sitemap/' ? 'page' : undefined} className="text-ring underline">
              {title}
            </a>
          </li>
        ))}
      </ReferenceSidebarNav>
    }>
      <ReferencePageMain heading="サイトマップ">
        <ul className="max-w-3xl space-y-10">
          {sitemapPages.map(({ path, title, description }) => (
            <li key={path} className="space-y-4">
              <ReferenceSectionHeading>
                <a href={import.meta.env.BASE_URL + path} aria-current={path === 'sitemap/' ? 'page' : undefined} className="text-ring underline">
                  {title}
                </a>
              </ReferenceSectionHeading>
              <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
            </li>
          ))}
        </ul>
      </ReferencePageMain>
    </ReferencePageShell>
  );
}
