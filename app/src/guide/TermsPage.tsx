import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';

export function TermsPage() {
  return <ReferencePageShell current="terms/" sidebarLabel="目次" sidebar={<ReferenceSidebarNav label="目次" trackSections links={[
        { href: "#section-1", label: "第1条（サービスについて）" },
        { href: "#section-2", label: "第2条（アカウント）" },
        { href: "#section-3", label: "第3条（利用者が作成したコンテンツ）" },
        { href: "#section-4", label: "第4条（禁止事項）" },
        { href: "#section-5", label: "第5条（サービスの変更、中断、終了）" },
        { href: "#section-6", label: "第6条（免責事項）" },
        { href: "#section-7", label: "第7条（規約の変更）" },
        { href: "#section-8", label: "第8条（準拠法）" },
        { href: "#section-9", label: "施行日と最終更新日" },
      ]} />}>
    <PageTelemetry page="terms" />
    <ReferencePageMain heading="利用規約">
      <div className="reference-prose space-y-5">
      <p>この利用規約（以下「本規約」といいます）は、Conflux（以下「本サービス」といいます）の利用条件を定めるものです。本サービスを利用する方は、本規約に同意したものとみなします。</p>
      <h2 id="section-1" className="text-xl font-bold">第1条（サービスについて）</h2>
      <p>本サービスは、『PSO2 ニュージェネシス』のクリエイティブスペースで使う回路の設計と動作確認を支援するツールです。本サービスは利用者が個人で開発・運営する非公式のファンツールであり、株式会社セガおよび『PSO2 ニュージェネシス』公式とは関係がありません。</p>
      <h2 id="section-2" className="text-xl font-bold">第2条（アカウント）</h2>
      <ol className="list-decimal space-y-1 pl-6">
        <li>本サービスの機能の一部は、ログインした利用者だけが利用できます。ログインには、Google アカウント、メールアドレスとパスワード、または匿名認証を使います。</li>
        <li>利用者は、自分のアカウントを自分で管理するものとします。アカウントを他人に使わせてはいけません。</li>
        <li>アカウントの不正な利用が分かった場合は、連絡先（support@conflux.reiun.com）までご連絡ください。</li>
      </ol>
      <h2 id="section-3" className="text-xl font-bold">第3条（利用者が作成したコンテンツ）</h2>
      <ol className="list-decimal space-y-1 pl-6">
        <li>利用者が本サービスで作成したスペース、パーツの配置、テンプレートなどのコンテンツの権利は、その利用者に帰属します。</li>
        <li>利用者は、共有設定を行うことで、他の利用者にコンテンツの閲覧や編集を許可できます。共有の範囲は、利用者自身が設定した内容に従います。</li>
        <li>利用者は、自分が権利を持つコンテンツ、または利用する権利を持つコンテンツだけを登録するものとします。</li>
      </ol>
      <h2 id="section-4" className="text-xl font-bold">第4条（禁止事項）</h2>
      <p>利用者は、本サービスの利用にあたり、次の行為をしてはいけません。</p>
      <ul className="reference-prose-list">
        <li>法令または公序良俗に反する行為</li>
        <li>他人のアカウントの不正な利用など、本サービスや他のシステムへの不正アクセスを試みる行為</li>
        <li>本サービスの運営を妨げる行為、サーバーやネットワークに過度な負荷をかける行為</li>
        <li>他の利用者への迷惑行為や、他の利用者の権利を侵害する行為</li>
        <li>他人の個人情報を、本人の同意なく収集したり公開したりする行為</li>
        <li>その他、運営者が不適切と判断する行為</li>
      </ul>
      <h2 id="section-5" className="text-xl font-bold">第5条（サービスの変更、中断、終了）</h2>
      <p>運営者は、利用者への事前の通知なく、本サービスの内容を変更したり、提供を中断または終了したりすることがあります。あらかじめ見込むことができる場合は、本サービス上でお知らせするよう努めます。</p>
      <h2 id="section-6" className="text-xl font-bold">第6条（免責事項）</h2>
      <ol className="list-decimal space-y-1 pl-6">
        <li>本サービスは、現状有姿で提供します。運営者は、本サービスの正確性、完全性、特定の目的への適合性について保証しません。</li>
        <li>運営者は、本サービスの利用によって生じた損害について、運営者に故意または重過失がある場合を除き、責任を負いません。</li>
        <li>システムの障害やサービスの終了などにより、利用者が作成したデータが消失することがあります。必要なデータは、利用者自身で書き出しなどの方法により控えを取るようお願いします。</li>
      </ol>
      <h2 id="section-7" className="text-xl font-bold">第7条（規約の変更）</h2>
      <p>運営者は、必要に応じて本規約を変更することがあります。変更した場合は、本サービス上でお知らせし、変更後の規約を公開した時点から効力を持つものとします。公開後に本サービスを利用した場合は、変更後の規約に同意したものとみなします。</p>
      <h2 id="section-8" className="text-xl font-bold">第8条（準拠法）</h2>
      <p>本規約の解釈と適用は、日本法に準拠するものとします。</p>
      <h2 id="section-9" className="text-xl font-bold">施行日と最終更新日</h2>
      <ul className="reference-prose-list">
        <li>施行日: 2026年12月1日</li>
        <li>最終更新日: 2026年12月1日</li>
      </ul>
      </div>
    </ReferencePageMain>
  </ReferencePageShell>;
}
