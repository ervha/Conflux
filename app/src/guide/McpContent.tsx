import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hostedMcpUrl } from '@/mcp/guide';

const connectRequest = `Conflux（https://conflux.reiun.com）について、https://conflux.reiun.com/llms.txt を読んで使い方を説明してください。そのあと、MCP サーバー ${hostedMcpUrl} に接続して、操作もお願いします。接続には Conflux のアカウント登録と、ブラウザでの認可が必要です。接続できたら、私のスペースの一覧を見せてください。`;
const explanationRequest = 'Conflux（https://conflux.reiun.com）について、https://conflux.reiun.com/llms.txt を読んで、使い方を説明してください。';

function CopyText({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setError(false);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(true);
    }
  };
  return <div>
    <p><code className="break-all">{text}</code></p>
    <Button type="button" variant="ghost" size="xs" onClick={() => void copy()}>
      {copied ? <Check /> : <Copy />}{copied ? `${label}をコピー済み` : `${label}をコピー`}
    </Button>
    <span role="status" className="sr-only">{copied ? `${label}をクリップボードにコピーしました` : ''}</span>
    {error && <p>コピーに失敗しました。テキストを選択してコピーしてください。</p>}
  </div>;
}

export function McpContent() {
  return (
    <>
      <h2 id="connect" className="text-xl font-bold">接続する</h2>
      <p>MCP の利用には Conflux のアカウント登録と、ブラウザでの認可が必要です。</p>
      <p>接続先 URL</p>
      <CopyText label="接続先 URL" text={hostedMcpUrl} />
      <p>AI への依頼文</p>
      <p>接続して操作まで任せる場合</p>
      <CopyText label="接続と操作の依頼文" text={connectRequest} />
      <p>使い方の説明だけの場合</p>
      <CopyText label="使い方の依頼文" text={explanationRequest} />
      <p>自分で設定する場合は、使うクライアントに合わせて次の手順で追加してください。</p>
      <p>クライアント ID を手入力する環境では、<a className="text-ring underline" href={new URL('/clients', hostedMcpUrl).href}>クライアント ID の発行ページ</a>で、利用するツールの戻り先 URL を指定して発行してください。</p>
      <ul className="reference-prose-list">
        <li>Claude（Web・デスクトップ）では、Customize → Connectors でカスタム Web コネクタを追加し、接続先の URL を入力します。OAuth クライアントを指定する場合は「Register automatically」を選べます。<a className="text-ring underline" href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp">Claude の接続手順</a></li>
        <li>ChatGPT（Web）では、設定の「アプリ」で開発者モードを有効にし、カスタムアプリを作成します。接続先の URL を入力し、認証方式に OAuth を選びます。利用できる操作はプランやワークスペースの設定により異なります。<a className="text-ring underline" href="https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta">ChatGPT の接続手順</a></li>
        <li>Cursor では、ユーザー設定の <code>~/.cursor/mcp.json</code> またはプロジェクトの <code>.cursor/mcp.json</code> を開き、<code>mcpServers</code> に <code>{`"conflux": {"url": "${hostedMcpUrl}"}`}</code> を追加します。<a className="text-ring underline" href="https://cursor.com/docs/mcp">Cursor の接続手順</a></li>
        <li>Claude Code では、<code>{`claude mcp add --transport http conflux ${hostedMcpUrl}`}</code> を実行します。<a className="text-ring underline" href="https://code.claude.com/docs/en/mcp">Claude Code の接続手順</a></li>
        <li>Gemini CLI では、<code>~/.gemini/settings.json</code> の <code>mcpServers</code> に <code>{`"conflux": {"httpUrl": "${hostedMcpUrl}"}`}</code> を追加します。<a className="text-ring underline" href="https://geminicli.com/docs/tools/mcp-server/">Gemini CLI の接続手順</a></li>
        <li>Codex では、<code>{`codex mcp add conflux --url ${hostedMcpUrl}`}</code> を実行します。<a className="text-ring underline" href="https://developers.openai.com/codex/mcp/">Codex の接続手順</a></li>
      </ul>
      <p>ブラウザで Conflux にログインし、クライアントが求める権限を確認してから接続を許可してください。回路の調査や診断には読み取り権限で十分です。編集を頼むには書き込み権限も必要です。</p>

      <h2 id="examples" className="text-xl font-bold">AI に頼めること</h2>
      <p>「このスペースの配線を診断して」「スイッチを押したときに何が起きるか調べて」のように依頼できます。編集権限のあるスペースでは、パーツの追加、配線の変更、チャンネルメモの更新なども頼めます。</p>

      <h2 id="deletion" className="text-xl font-bold">削除を承認する</h2>
      <p>スペースの削除や、ごみ箱にあるパーツの完全削除を頼むと、AI が確認用の URL を案内します。ブラウザで接続時と同じアカウントにログインし、表示された対象を確認してください。承認したら AI に伝えると、AI が操作を再実行します。取りやめる場合は、確認画面でキャンセルできます。</p>
      <p>パーツをごみ箱に移す操作は、完全削除とは別です。ごみ箱にあるパーツは、保存期限内であれば元に戻せます。</p>
    </>
  );
}
