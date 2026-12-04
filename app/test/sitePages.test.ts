// @vitest-environment node
import { globSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { expect, test } from 'vitest';
import { sitePages, sitemapPages } from '../src/sitePages';

const appRoot = new URL('..', import.meta.url);

test('すべてのページ入口が一度ずつ登録されている', () => {
  const entries = globSync('**/index.html', {
    cwd: appRoot,
    exclude: ['dist', 'dist-preview', 'mcp/dist', 'node_modules', 'public', 'test'],
  });
  expect(sitePages.map(({ path }) => path + 'index.html').sort()).toEqual(entries.sort());
});

test('ビルドしたサイトマップには掲載対象のページだけが入る', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'conflux-sitemap-'));
  try {
    await build({ logLevel: 'silent', build: { outDir } });
    const xml = await readFile(join(outDir, 'sitemap.xml'), 'utf8');
    const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), ([, url]) => url);
    expect(urls).toEqual(
      sitemapPages.map(({ path }) => `https://conflux.reiun.com/${path}`),
    );
    expect(urls).toContain('https://conflux.reiun.com/sitemap/');
    expect(urls).not.toContain('https://conflux.reiun.com/research/');
    await expect(readFile(join(outDir, 'robots.txt'), 'utf8')).resolves.toContain(
      'Sitemap: https://conflux.reiun.com/sitemap.xml',
    );
    await expect(readFile(join(outDir, 'sitemap/index.html'), 'utf8')).resolves.toContain(
      '<title>サイトマップ | Conflux</title>',
    );
    const adPages = new Set(['parts/', 'help/', 'changelog/', 'mcp/', 'sitemap/', 'privacy/', 'terms/']);
    for (const { path } of sitePages) {
      const html = await readFile(join(outDir, path, 'index.html'), 'utf8');
      const head = html.split('</head>')[0] ?? '';
      expect(head.includes('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7030945622234491')).toBe(adPages.has(path));
    }
    await expect(readFile(join(outDir, 'ads.txt'), 'utf8')).resolves.toBe(
      'google.com, pub-7030945622234491, DIRECT, f08c47fec0942fa0\n',
    );
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}, 30_000);
