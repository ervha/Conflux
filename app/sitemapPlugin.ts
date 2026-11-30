import type { Plugin } from 'vite';
import { sitemapPages } from './src/sitePages.ts';

const siteOrigin = 'https://conflux.reiun.com';

export function sitemapPlugin(): Plugin {
  return {
    name: 'conflux-sitemap',
    apply: 'build',
    generateBundle() {
      const urls = sitemapPages.map(({ path }) => {
        const url = new URL(path, siteOrigin).href.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        return `  <url><loc>${url}</loc></url>`;
      });
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          ...urls,
          '</urlset>',
          '',
        ].join('\n'),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nSitemap: ${siteOrigin}/sitemap.xml\n`,
      });
    },
  };
}
