import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';

import { ReferenceSection } from '@/shell/ReferenceSection';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';
import { PageTelemetry } from '@/telemetry/PageTelemetry';

import { KeyboardShortcutList } from './KeyboardShortcutList';

const sections = [
  {
    id: 'intro',
    title: 'はじめに',
    content: <p>Conflux では、PSO2:NGS のクリエイティブスペースで使うパーツと配線を盤面にまとめ、回路の動きをシミュレーションできます。</p>,
  },
  {
    id: 'basics',
    title: '基本操作',
    content: <>
      <p>スペースを作成または選択します。盤面でパーツをドラッグすると配置を変えられます。空白をドラッグすると表示範囲が移動し、スクロールで拡大・縮小できます。</p>
      <p>「パーツを追加」を押してキューブ種別を選びます。追加済みのパーツは「パーツを編集」から名前や設定を変更できます。</p>
      <p>パーツのコネクト設定で送信・受信アクションとチャンネルを指定します。同じチャンネルを設定した送信側と受信側がつながります。種類ごとの設定は<a href="/parts/" className="text-ring underline">パーツ仕様一覧</a>を参照してください。</p>
    </>,
  },
  {
    id: 'keyboard-shortcuts',
    title: 'キーボードショートカット',
    content: <KeyboardShortcutList />,
  },
  {
    id: 'channel-bulk-edit',
    title: 'CH 一括変更',
    content: <>
      <p>「ツール」の「CH 一括変更」から、編集中のスペースで使っているチャンネル番号をまとめて変更できます。</p>
      <ul className="reference-prose-list">
        <li>「範囲シフト」では、開始 CH から終了 CH までのチャンネル番号をシフト量の分だけ増減します。</li>
        <li>「番号置換」では、変更元 CH を指定した変更先 CH に置き換えます。</li>
      </ul>
      <p>適用前に変更対象とチャンネルの統合に関する警告を確認します。統合先に複数のメモが集まる場合は、残す内容を決めます。「変更を確認して適用」を押し、確認画面で「変更を適用」を押します。適用後は Ctrl+Z で一括変更を元に戻せます。</p>
    </>,
  },
  {
    id: 'wiring',
    title: '配線チェックと診断の読み方',
    content: <>
      <p>「配線チェック」では、実機で確認した項目にチェックを入れ、完了率で残りを確認します。</p>
      <p>「診断」では、エラーと警告の件数を確認できます。各項目の説明を読み、表示されているボタンで該当チャンネルを強調するか、該当パーツへ移動します。</p>
    </>,
  },
  {
    id: 'sharing',
    title: '共有と招待',
    content: <>
      <p>クラウドに保存したスペースは、ヘッダーの「共有」から招待できます。オーナーが編集者用または閲覧者用のリンクを発行し、招待された人がリンクを開いてログインすると参加できます。</p>
      <ul className="reference-prose-list">
        <li>オーナーは内容の編集、スペース名の変更や削除、招待リンクの発行・失効、参加者の管理ができます。</li>
        <li>編集者はパーツ・配線・メモ・配線チェックを編集できます。</li>
        <li>閲覧者はスペースの内容を閲覧できます。</li>
      </ul>
    </>,
  },
  {
    id: 'data',
    title: 'データの入出力',
    content: <>
      <p>「スペースの入出力」からスペースを .conflux または JSON（.json）形式で書き出せます。どちらの形式も、読み込むと新しいスペースとして追加されます。</p>
      <p>.conflux は gzip で圧縮するため、ファイル容量を抑えられます。JSON は無圧縮のため、同じスペースを書き出すと .conflux より容量が大きくなる傾向があります。</p>
      <p>盤面の「SVG保存」または「PNG保存」で、盤面全体を画像として保存できます。</p>
    </>,
  },
  {
    id: 'mcp',
    title: 'AI との連携（MCP）',
    content: <p>Conflux を MCP 対応の AI につなぐと、クラウドに保存したスペースの回路の調査や編集、動作確認を頼めます。接続方法は<a href={import.meta.env.BASE_URL + 'mcp/'} className="text-ring underline">AI との連携</a>をご覧ください。</p>,
  },
  {
    id: 'support',
    title: '困ったとき',
    content: <p>ヘッダーの「問題を報告」から送信できます。</p>,
  },
  {
    id: 'sponsor',
    title: '開発を支援する',
    content: <p>GitHub Sponsors から Conflux の開発を支援できます。<a href="https://github.com/sponsors/ervha" target="_blank" rel="noreferrer" className="text-ring underline">開発を支援する</a></p>,
  },
  {
    id: 'telemetry',
    title: '収集する項目',
    content: <>
      <p>アプリの改善と不具合の把握のため、端末内で利用回数と構造化したエラー情報を 1 日（UTC）ごとにまとめて集計します。</p>
      <p>収集する項目は次の種類と回数だけです。</p>
      <ul className="reference-prose-list">
        <li>共通情報: スキーマ版数、日付（UTC）、アプリの版番号、画面幅の区分（compact / regular）、ログイン状態の区分（guest / signed_in）。</li>
        <li>各機能の利用回数（固定キーと回数）:
          <ul className="reference-prose-list">
            <li>ページ表示（エディタ、招待参加、パーツ仕様一覧、ヘルプ（AI との連携を含む）、更新履歴、調査一覧、サイトマップ、プライバシーポリシー、利用規約）</li>
            <li>案内（ガイドツアーの開始・完了・スキップ、クイックヘルプの表示）</li>
            <li>スペース・認証・共有（ゲスト/クラウドスペースの作成・削除・退出、Google・メール・匿名ログインと移行完了、招待の作成・参加、オーナー譲渡）</li>
            <li>盤面編集（パーツの追加・編集・複製・削除、ドラッグ接続、自動整列、CH 一括変更、元に戻す/やり直し）</li>
            <li>シミュレーション・確認（開始・操作発火・速度変更、診断・タイムライン・編集履歴・配線チェックの表示、配線チェックの切り替え、編集履歴の巻き戻し）</li>
            <li>テンプレート・版・入出力・報告（テンプレートの保存・適用、名前つき版の保存・プレビュー・復元、.conflux / JSON / SVG / PNG 書き出し、読み込み、問題の報告送信）</li>
            <li>パーツ仕様一覧（絞り込みの実行）</li>
          </ul>
        </li>
        <li>エラー情報: 発生ページと領域の区分、例外クラス名・エラーコード（固定の列挙値）、読み込み済み配信スクリプトの位置（チャンク名・行・列）、これらをまとめた 8 桁の識別子、発生回数。</li>
      </ul>
      <p>次の内容は記録・送信しません。</p>
      <ul className="reference-prose-list">
        <li>回路の内容（パーツ構成・配線・パラメータ）、パーツ名・タグ・説明</li>
        <li>スペース名、チャンネルメモ、テンプレートや名前つき版の名前・メモ</li>
        <li>検索語（盤面検索やパーツ仕様一覧の入力語）</li>
        <li>招待リンクのトークンや参加者の情報、問題の報告に入力した件名・本文</li>
        <li>生のエラーメッセージ、スタックトレース、端末やアカウントを特定する情報（UID・メールアドレス等）</li>
      </ul>
      <p>ヘッダーの「設定」にある「使用状況とエラー情報を送信する」をオフにすると、端末内の未送信データを削除し、計測と送信を停止します。</p>
    </>,
  },
  {
    id: 'policies',
    title: 'プライバシーポリシーと利用規約',
    content: <p><a href={import.meta.env.BASE_URL + 'privacy/'} className="text-ring underline">プライバシーポリシー</a>と<a href={import.meta.env.BASE_URL + 'terms/'} className="text-ring underline">利用規約</a>をご確認ください。</p>,
  },
  {
    id: 'faq',
    title: 'FAQ',
    content: <dl className="reference-definitions">
      <div><dt>ログインしなくても使えますか？</dt><dd>使えます。ゲストのスペースは端末内の IndexedDB に保存されます。</dd></div>
      <div><dt>閲覧者は編集できますか？</dt><dd>スペースの内容を編集する権限はありません。</dd></div>
      <div><dt>.conflux と JSON の違いは何ですか？</dt><dd>.conflux は圧縮形式で、JSON は同じ内容を圧縮せずに保存する形式です。どちらも読み込むと新しいスペースとして追加されます。</dd></div>
    </dl>,
  },
];

export function HelpPage() {
  return (
    <>
      <PageTelemetry page="help" />
      <a href="#help-main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-card focus:p-3">本文へ移動</a>
      <ReferencePageShell current="help/" sidebarLabel="目次" sidebar={
        <ReferenceSidebarNav label="目次" trackSections links={sections.map(({ id, title }) => ({ href: `#${id}`, label: title }))} />
      }>
        <ReferencePageMain id="help-main" tabIndex={-1} heading="ヘルプ">
          <div className="reference-stack">
            {sections.map(({ id, title, content }) => (
              <ReferenceSection key={id} headingId={id} heading={title}>
                <div className="reference-prose">{content}</div>
              </ReferenceSection>
            ))}
          </div>
        </ReferencePageMain>
      </ReferencePageShell>
    </>
  );
}
