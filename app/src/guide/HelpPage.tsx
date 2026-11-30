import { ReferenceHeader } from './ReferenceHeader';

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
      <p>パーツのコネクト設定で送信・受信アクションとチャンネルを指定します。同じチャンネルを設定した送信側と受信側がつながります。種類ごとの設定は<a href="/parts/" className="text-cat-accent underline">パーツ仕様一覧</a>を参照してください。</p>
    </>,
  },
  {
    id: 'channel-bulk-edit',
    title: 'CH 一括変更',
    content: <>
      <p>「スペース入出力・ツール」の「CH 一括変更」から、編集中のスペースで使っているチャンネル番号をまとめて変更できます。</p>
      <ul className="list-disc space-y-1 ps-5">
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
      <ul className="list-disc space-y-1 ps-5">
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
      <p>「スペース入出力・ツール」からスペースを .conflux または JSON（.json）形式で書き出せます。どちらの形式も、読み込むと新しいスペースとして追加されます。</p>
      <p>.conflux は gzip で圧縮するため、ファイル容量を抑えられます。JSON は無圧縮のため、同じスペースを書き出すと .conflux より容量が大きくなる傾向があります。</p>
      <p>盤面の「SVG保存」または「PNG保存」で、盤面全体を画像として保存できます。</p>
    </>,
  },
  {
    id: 'research',
    title: '調査一覧の使い方',
    content: <p><a href="/research/" className="text-cat-accent underline">実機調査一覧</a>からパーツを開き、調査区分を選んで担当を表明します。実機で調べた結果と証跡を記録し、担当者とは別の人が検証します。3区分すべてが検証済みになると、そのパーツが進捗に数えられます。</p>,
  },
  {
    id: 'support',
    title: '困ったとき',
    content: <p>エディタの「設定」または実機調査一覧のヘッダーから「問題を報告」を開けます。</p>,
  },
  {
    id: 'faq',
    title: 'FAQ',
    content: <dl className="space-y-3">
      <div><dt className="font-medium">ログインしなくても使えますか？</dt><dd>使えます。ゲストのスペースは端末内の IndexedDB に保存されます。</dd></div>
      <div><dt className="font-medium">閲覧者は編集できますか？</dt><dd>スペースの内容を編集する権限はありません。</dd></div>
      <div><dt className="font-medium">.conflux と JSON の違いは何ですか？</dt><dd>.conflux は圧縮形式で、JSON は同じ内容を圧縮せずに保存する形式です。どちらも読み込むと新しいスペースとして追加されます。</dd></div>
      <div><dt className="font-medium">パーツ仕様一覧と実機調査一覧の違いは何ですか？</dt><dd>パーツ仕様一覧はパーツの設定やコネクトの動作を調べるページです。実機調査一覧には実機で調べる項目と進捗が載っています。</dd></div>
    </dl>,
  },
];

export function HelpPage() {
  return (
    <div className="min-h-dvh bg-cat-bg text-cat-fg">
      <a href="#help-main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-cat-surface focus:p-3">本文へ移動</a>
      <ReferenceHeader current="help/" />
      <main id="help-main" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <h1 className="mb-6 text-2xl font-bold sm:text-3xl">ヘルプ</h1>
        <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav aria-label="目次" className="self-start border border-cat-border bg-cat-surface p-4 text-sm lg:sticky lg:top-4">
            <ul className="flex flex-wrap gap-x-4 gap-y-2 lg:flex-col">
              {sections.map(({ id, title }) => <li key={id}><a className="text-cat-accent underline" href={`#${id}`}>{title}</a></li>)}
            </ul>
          </nav>
          <div className="max-w-3xl space-y-6">
            {sections.map(({ id, title, content }) => (
              <section key={id} aria-labelledby={id} className="border-t border-cat-border pt-4">
                <h2 id={id} className="mb-3 text-lg font-semibold">{title}</h2>
                <div className="space-y-2 text-sm leading-relaxed">{content}</div>
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
