interface PageRegistration {
  path: '' | `${string}/`;
  title: string;
  description: string;
  showInHeader: boolean;
  showInSitemap: boolean;
}

export const sitePages = [
  { path: '', title: 'エディタ', description: 'パーツを配置し、配線を組んで回路の動きをシミュレーションできます。', showInHeader: true, showInSitemap: true },
  { path: 'parts/', title: 'パーツ仕様一覧', description: 'パーツの種類や設定、コネクトの送受信条件を調べられます。', showInHeader: true, showInSitemap: true },
  { path: 'help/', title: 'ヘルプ', description: '基本操作、スペースの共有、データの入出力などの使い方を確認できます。', showInHeader: true, showInSitemap: true },
  { path: 'mcp/', title: 'AI との連携（MCP）', description: 'AI と接続して回路の調査や編集を依頼できます。', showInHeader: true, showInSitemap: true },
  { path: 'changelog/', title: '更新履歴', description: 'バージョンごとの変更内容を確認できます。', showInHeader: false, showInSitemap: true },
  { path: 'research/', title: '実機調査一覧', description: 'パーツとコネクトの実機調査項目や進捗を確認できます。', showInHeader: false, showInSitemap: false },
  { path: 'privacy/', title: 'プライバシーポリシー', description: '利用者の情報の取り扱いについて確認できます。', showInHeader: false, showInSitemap: true },
  { path: 'terms/', title: '利用規約', description: '本サービスの利用条件を確認できます。', showInHeader: false, showInSitemap: true },
  { path: 'sitemap/', title: 'サイトマップ', description: 'Conflux の公開ページを一覧で確認できます。', showInHeader: false, showInSitemap: true },
] as const satisfies readonly PageRegistration[];

export type SitePage = (typeof sitePages)[number]['path'];

export const sitemapPages = sitePages.filter((page) => page.showInSitemap);
