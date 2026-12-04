import { browserLogo, browserStyle, html, loginMarkup, loginScript } from '../browserLogin.ts';
import type { Authorization, Client } from './protocol.ts';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export function consentPage(input: {
  client: Client; request: Authorization; ticket: string; nonce: string; firebase: FirebaseWebConfig;
}) {
  const { client, request, ticket, nonce, firebase } = input;
  return `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conflux への接続を許可</title>
${browserStyle(nonce)}
<main>
  ${browserLogo}
  <h1>Conflux への接続を許可</h1>
  <dl>
    <dt>クライアント名（クライアントの申告）</dt><dd><bdi>${html(client.name)}</bdi></dd>
    <dt>接続先</dt><dd><bdi>${html(request.redirectUri)}</bdi></dd>
  </dl>
${loginMarkup}
  <form id="decision" method="post" action="/authorize/approve">
    <fieldset>
      <legend>許可する操作</legend>
      <label class="scope-option"><input type="radio" name="scope" value="spaces:read" ${request.scope === 'spaces:read' ? 'checked' : ''}> 読み取りのみ（spaces:read）</label>
      ${request.scope !== 'spaces:read' ? '<label class="scope-option"><input type="radio" name="scope" value="spaces:read spaces:write" checked> 読み取りと編集（spaces:read + spaces:write）</label><p>スペースや回路の作成・編集・削除を許可します。スペースの削除とごみ箱からの完全削除には、実行時にもう一度確認が必要です。</p>' : ''}
    </fieldset>
    <input type="hidden" name="ticket" value="${html(ticket)}">
    <button id="approve" name="decision" value="approve" disabled>接続を許可</button>
    <button name="decision" value="deny" formnovalidate>キャンセル</button>
  </form>
</main>
<script nonce="${nonce}" type="module">
const byId = (id) => document.getElementById(id);
const status = byId('status');
const approve = byId('approve');
const form = byId('decision');
const cancel = form.querySelector('[value=deny]');
const switchAccount = byId('switch');
let user;
const onUser = (currentUser) => {
  user = currentUser;
  approve.disabled = !user;
};
form.onsubmit = async (event) => {
  event.preventDefault();
  const decision = event.submitter === cancel ? 'deny' : 'approve';
  approve.disabled = cancel.disabled = switchAccount.disabled = true;
  try {
    const body = new URLSearchParams(new FormData(form));
    body.set('decision', decision);
    if (decision === 'approve') {
      if (!user) return;
      body.set('id_token', await user.getIdToken());
    }
    const response = await fetch(form.action, {
      method: 'POST', body, headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error();
    const { redirect_uri } = await response.json();
    window.location.assign(redirect_uri);
  } catch {
    status.textContent = '接続の確認に失敗しました。ページを開き直してから、もう一度お試しください。';
  } finally {
    approve.disabled = !user;
    cancel.disabled = switchAccount.disabled = false;
  }
};
${loginScript(firebase)}
</script>
</html>`;
}
