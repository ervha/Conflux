import { PageTelemetry } from '@/telemetry/PageTelemetry';
import { ReferencePageMain } from '@/shell/ReferencePageMain';
import { ReferencePageShell } from '@/shell/ReferencePageShell';
import { ReferenceSidebarNav } from '@/shell/ReferenceSidebarNav';

export function PrivacyPage() {
  return <ReferencePageShell current="privacy/" sidebarLabel="目次" sidebar={<ReferenceSidebarNav label="目次" trackSections links={[
        { href: "#section-1", label: "運営者と連絡先" },
        { href: "#section-2", label: "取得する情報と利用目的" },
        { href: "#section-3", label: "Cookie について" },
        { href: "#section-4", label: "第三者への提供" },
        { href: "#section-5", label: "情報の管理と保存期間" },
        { href: "#section-6", label: "課金と広告について" },
        { href: "#section-7", label: "本ポリシーの変更" },
        { href: "#section-8", label: "施行日と最終更新日" },
      ]} />}>
    <PageTelemetry page="privacy" />
    <ReferencePageMain heading="プライバシーポリシー">
      <div className="reference-prose space-y-5">
      <p>Conflux（以下「本サービス」といいます）の運営者（以下「運営者」といいます）は、本サービスにおける利用者の情報の取り扱いについて、以下のとおりプライバシーポリシー（以下「本ポリシー」といいます）を定めます。</p>
      <h2 id="section-1" className="text-xl font-bold">運営者と連絡先</h2>
      <ul className="reference-prose-list">
        <li>運営者: reiun（個人開発者）</li>
        <li>連絡先: support@conflux.reiun.com</li>
      </ul>
      <h2 id="section-2" className="text-xl font-bold">取得する情報と利用目的</h2>
      <h3 className="text-lg font-bold">アカウント情報</h3>
      <p>本サービスは、ログインの仕組みとして Firebase Authentication を利用しています。Google ログイン、メールアドレスとパスワードによるログイン、匿名認証のいずれかで利用できます。ログインに使うメールアドレスなどの認証情報は、Firebase Authentication に保持されます。運営者は、これらの情報をアカウントの管理と本人確認のために利用します。</p>
      <h3 className="text-lg font-bold">利用者が作成したデータ</h3>
      <p>利用者が作成したスペース、パーツの配置、テンプレート、名前つき版などのデータは、Cloud Firestore に保存されます。これらのデータは、共有設定に応じて、共有相手が閲覧したり編集したりできます。共有の範囲は、利用者自身が設定した内容に従います。</p>
      <h3 className="text-lg font-bold">実機調査の記録</h3>
      <p>実機調査に参加する利用者は、調査で使う名前を自分で申告して登録します。記録される内容は、パーツごとの確認結果です。</p>
      <h3 className="text-lg font-bold">問題の報告フォーム</h3>
      <p>問題の報告フォームでは、件名と内容だけを送信します。送信した人の情報は収集しません。また、このフォームからは返信できないことを、フォームに明記しています。</p>
      <h3 className="text-lg font-bold">使用状況とエラー情報</h3>
      <p>運営者は、アプリの改善のために、使用状況とエラー情報を送信する機能（以下「テレメトリ」といいます）を備えています。</p>
      <ul className="reference-prose-list">
        <li>収集するのは、起きた事象の種類と回数だけの匿名の集計と、エラーの構造化情報です。エラーの本文や、利用者が作成した内容は送信しません。</li>
        <li>テレメトリは設定でいつでも停止できます。停止すると、送信は完全に止まります。</li>
        <li>保存期間は90日で、期限が来たものから自動で削除されます。</li>
        <li>テレメトリの送信は、本ポリシーの公開と同時に開始します。</li>
      </ul>
      <h3 className="text-lg font-bold">Google Analytics</h3>
      <p>本サービスは、公開ページでのみ Google Analytics 4 を利用しています。調査ページは対象外です。Google Analytics は Cookie を使ってアクセスの状況を計測します。Google Analytics は、テレメトリと同じ設定で停止できます。停止した場合は、計測のためのプログラム自体を読み込みません。</p>
      <h3 className="text-lg font-bold">不正利用対策</h3>
      <p>本サービスは、不正利用対策として Firebase App Check を利用し、reCAPTCHA v3 で通信の正当性を確認しています。</p>
      <h3 className="text-lg font-bold">MCP サーバーの記録</h3>
      <p>AI ツールから接続するための MCP サーバーでは、利用者本人が認可した範囲でのみ、その利用者のデータにアクセスします。運営者は、運用のためにアクセスログを保持します。アクセスログは Cloud Logging に30日間保持し、監査記録は90日で自動で削除されます。</p>
      <h2 id="section-3" className="text-xl font-bold">Cookie について</h2>
      <p>本サービスは、Google Analytics の計測と広告配信のために Cookie を使います。Cookie の受け入れはブラウザの設定で止めることができます。また、本サービスの設定で Google Analytics を停止した場合は、計測のためのプログラム自体を読み込みません。</p>
      <h2 id="section-4" className="text-xl font-bold">第三者への提供</h2>
      <p>運営者は、法令に基づく場合を除き、利用者の情報を第三者に提供しません。なお、本サービスは Google の Firebase と Google Analytics を利用しており、各サービスにおける情報の取り扱いは Google の定めるポリシーに従います。</p>
      <h2 id="section-5" className="text-xl font-bold">情報の管理と保存期間</h2>
      <p>運営者は、取得した情報を利用目的の達成に必要な範囲で保持し、適切に管理します。保存期間が定められている情報については、各項目に記載した期間を過ぎたものを削除します。情報の開示や削除についての問い合わせは、連絡先までご連絡ください。</p>
      <h2 id="section-6" className="text-xl font-bold">課金と広告について</h2>
      <p>本サービスには、現時点でアプリ内課金はありません。これを変更する場合は、本ポリシーを改定してお知らせします。</p>
      <h3 className="text-lg font-bold">広告配信</h3>
      <p>本サービスは Google AdSense による広告配信を行っています。広告配信事業者は Cookie を使用して、利用者の興味に応じた広告を表示します。パーソナライズ広告は <a href="https://adssettings.google.com/" className="text-ring underline">Google の広告設定</a>で無効にできます。詳しくは <a href="https://policies.google.com/technologies/ads" className="text-ring underline">Google の広告に関するポリシー</a>をご確認ください。</p>
      <h2 id="section-7" className="text-xl font-bold">本ポリシーの変更</h2>
      <p>運営者は、必要に応じて本ポリシーを変更することがあります。変更した場合は、本サービス上でお知らせし、変更後のポリシーを公開した時点から効力を持つものとします。</p>
      <h2 id="section-8" className="text-xl font-bold">施行日と最終更新日</h2>
      <ul className="reference-prose-list">
        <li>施行日: 2026年12月1日</li>
        <li>最終更新日: 2026年12月4日</li>
      </ul>
      </div>
    </ReferencePageMain>
  </ReferencePageShell>;
}
