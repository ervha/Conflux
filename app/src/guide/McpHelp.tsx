import { hostedMcpUrl } from '@/mcp/guide';

export function McpHelp() {
  return (
    <>
      <p>Conflux を MCP 対応の AI につなぐと、クラウドに保存したスペースの回路を調べたり、編集や動作確認を頼んだりできます。</p>

      <h3 className="font-semibold">接続する</h3>
      <p>接続先は <code className="break-all">{hostedMcpUrl}</code> です。接続設定を扱える AI には、この URL を渡して登録を頼めます。自分で設定する場合は、使うクライアントに合わせて次の手順で追加してください。</p>
      <ul className="reference-prose-list">
        <li>Claude（Web・デスクトップ）では、Customize → Connectors でカスタム Web コネクタを追加し、接続先の URL を入力します。OAuth クライアントを指定する場合は「Register automatically」を選べます。<a className="text-ring underline" href="https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp">Claude の接続手順</a></li>
        <li>ChatGPT（Web）では、設定の「アプリ」で開発者モードを有効にし、カスタムアプリを作成します。接続先の URL を入力し、認証方式に OAuth を選びます。利用できる操作はプランやワークスペースの設定により異なります。<a className="text-ring underline" href="https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta">ChatGPT の接続手順</a></li>
        <li>Cursor では、ユーザー設定の <code>~/.cursor/mcp.json</code> またはプロジェクトの <code>.cursor/mcp.json</code> を開き、<code>mcpServers</code> に <code>{`"conflux": {"url": "${hostedMcpUrl}"}`}</code> を追加します。<a className="text-ring underline" href="https://cursor.com/docs/mcp">Cursor の接続手順</a></li>
      </ul>
      <p>ブラウザで Conflux にログインし、クライアントが求める権限を確認してから接続を許可してください。回路の調査や診断には読み取り権限で十分です。編集を頼むには書き込み権限も必要です。</p>

      <h3 className="font-semibold">AI に頼めること</h3>
      <p>「このスペースの配線を診断して」「スイッチを押したときに何が起きるか調べて」のように依頼できます。編集権限のあるスペースでは、パーツの追加、配線の変更、チャンネルメモの更新なども頼めます。</p>

      <h3 className="font-semibold">削除を承認する</h3>
      <p>スペースの削除や、ごみ箱にあるパーツの完全削除を頼むと、AI が確認用の URL を案内します。ブラウザで接続時と同じアカウントにログインし、表示された対象を確認してください。承認したら AI に伝えると、AI が操作を再実行します。取りやめる場合は、確認画面でキャンセルできます。</p>
      <p>パーツをごみ箱に移す操作は、完全削除とは別です。ごみ箱にあるパーツは、保存期限内であれば元に戻せます。</p>
    </>
  );
}
