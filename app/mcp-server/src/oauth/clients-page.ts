import { browserLogo, browserStyle, loginMarkup, loginScript } from '../browserLogin.ts';
import type { FirebaseWebConfig } from './consent.ts';

export function clientsPage({ nonce, firebase }: { nonce: string; firebase: FirebaseWebConfig }) {
  return `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>クライアント ID の発行</title>
${browserStyle(nonce)}
<main>
  ${browserLogo}
  <h1>クライアント ID の発行</h1>
  <p>利用するツールの戻り先 URL を入力してください。</p>
  ${loginMarkup}
  <section id="clients" hidden>
    <form id="create">
      <label for="redirect">戻り先 URL</label>
      <input id="redirect" type="url" required>
      <label for="name">名前（任意）</label>
      <input id="name" maxlength="120">
      <button type="submit">発行する</button>
    </form>
    <p id="result" role="status"></p>
    <h2>発行したクライアント</h2>
    <div id="list"></div>
  </section>
</main>
<script nonce="${nonce}" type="module">
const byId = (id) => document.getElementById(id);
const status = byId('status');
const switchAccount = byId('switch');
const section = byId('clients');
const list = byId('list');
const result = byId('result');
let user;
async function request(action, fields = {}) {
  const current = user;
  if (!current) throw new Error();
  const body = new URLSearchParams({ action, id_token: await current.getIdToken(), ...fields });
  const response = await fetch('/clients/manage', { method: 'POST', body });
  if (current !== user) throw new Error();
  if (!response.ok) throw new Error((await response.json()).error);
  return response.json();
}
async function refresh() {
  const data = await request('list');
  list.replaceChildren();
  if (!data.clients.length) list.textContent = '発行したクライアントはありません。';
  for (const client of data.clients) {
    const item = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = client.name;
    const id = document.createElement('p');
    id.textContent = client.id;
    const redirect = document.createElement('p');
    redirect.textContent = client.redirects[0];
    const copy = document.createElement('button');
    copy.textContent = 'ID をコピー';
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(client.id); result.textContent = 'コピーしました。'; }
      catch { result.textContent = 'コピーできませんでした。ID を選択してコピーしてください。'; }
    };
    const remove = document.createElement('button');
    remove.textContent = '削除';
    remove.onclick = async () => {
      if (!window.confirm('このクライアントを削除しますか？')) return;
      remove.disabled = true;
      try { await request('delete', { client_id: client.id }); await refresh(); result.textContent = '削除しました。'; }
      catch { result.textContent = '削除できませんでした。'; remove.disabled = false; }
    };
    item.append(title, id, redirect, copy, remove);
    list.append(item);
  }
}
const onUser = (current) => {
  user = current;
  section.hidden = !user;
  list.replaceChildren();
  result.textContent = '';
  if (user) void refresh().catch(() => { if (user === current) result.textContent = '一覧を読み込めませんでした。'; });
};
byId('create').onsubmit = async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const data = await request('create', { redirect_uri: byId('redirect').value, name: byId('name').value });
    await refresh();
    result.textContent = '発行しました。クライアント ID: ' + data.client_id;
  } catch (error) {
    result.textContent = error.message === 'invalid_redirect_uri'
      ? '戻り先 URL は HTTPS、または localhost・127.0.0.1 の HTTP を指定してください。'
      : '発行できませんでした。入力内容を確認してください。';
  } finally { button.disabled = false; }
};
${loginScript(firebase)}
</script>
</html>`;
}
