import type { Auth } from 'firebase-admin/auth';
import { z } from 'zod';
import type { ConfirmationGate } from '@/mcp/confirmation';
import { ToolError } from '@/mcp/storage';
import { browserResponse, browserLogo, browserStyle, loginMarkup, loginScript } from './browserLogin.ts';
import type { FirebaseWebConfig } from './oauth/consent.ts';
import { opaque } from './oauth/protocol.ts';

const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('inspect') }),
  z.object({ action: z.literal('cancel') }),
  z.object({ action: z.literal('approve'), spaceNameConfirmation: z.string().max(100).optional() }),
]);

function page(nonce: string, firebase: FirebaseWebConfig) {
  return `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>削除操作の確認 | Conflux</title>
${browserStyle(nonce)}
<main>
  ${browserLogo}
  <h1>削除操作の確認</h1>
  ${loginMarkup}
  <form id="confirmation" hidden>
    <h2 id="operation"></h2>
    <dl id="summary"></dl>
    <label id="name-label" hidden>確認のためスペース名を入力
      <input id="space-name" maxlength="100" autocomplete="off">
    </label>
    <button value="approve">削除を承認</button>
    <button value="cancel" formnovalidate>操作を取り消す</button>
  </form>
</main>
<script nonce="${nonce}" type="module">
const byId = (id) => document.getElementById(id);
const status = byId('status');
const form = byId('confirmation');
const name = byId('space-name');
let user;
async function request(current, action) {
  const response = await fetch(location.pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await current.getIdToken() },
    body: JSON.stringify({ action, spaceNameConfirmation: name.value }),
  });
  if (!response.ok) throw new Error((await response.json()).error);
  return response.json();
}
function show(view) {
  const summary = view.summary;
  const space = summary.action === 'delete_space';
  byId('operation').textContent = space ? 'スペースを削除' : 'ごみ箱からパーツを完全に削除';
  const rows = [['スペース', summary.spaceName], ...(space
    ? [['パーツ数', summary.activePartCount], ['ごみ箱内のパーツ数', summary.trashedPartCount]]
    : [['パーツ', summary.partName], ['種類', summary.cubeType]]),
    ['有効期限', new Date(view.expiresAt).toLocaleTimeString('ja-JP')]];
  const list = byId('summary');
  list.replaceChildren();
  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    list.append(term, detail);
  }
  const pending = view.status === 'pending';
  byId('name-label').hidden = !pending || !view.requiresSpaceNameConfirmation;
  name.required = pending && view.requiresSpaceNameConfirmation;
  form.querySelector('[value=approve]').hidden = !pending;
  form.querySelector('[value=cancel]').hidden = !pending && view.status !== 'approved';
  form.hidden = false;
  status.textContent = ({
    pending: '対象を確認してから承認してください。',
    approved: '承認しました。MCP クライアントに戻って操作を再実行してください。',
    cancelled: '操作を取り消しました。',
    consumed: 'この確認は使用済みです。',
    expired: '有効期限が切れました。MCP クライアントから確認をやり直してください。',
  })[view.status];
}
function showError(error) {
  status.textContent = error.message === 'confirmation_name_mismatch'
    ? 'スペース名が一致しません。'
    : '確認を取得または更新できませんでした。ログイン中のアカウントと有効期限を確認してください。';
}
const onUser = async (current) => {
  user = current;
  form.hidden = true;
  name.value = '';
  if (!current) return;
  status.textContent = '削除対象を確認しています。';
  try {
    const view = await request(current, 'inspect');
    if (user === current) show(view);
  } catch (error) {
    if (user === current) showError(error);
  }
};
form.onsubmit = async (event) => {
  event.preventDefault();
  if (!user) return;
  const current = user;
  const buttons = [...form.querySelectorAll('button')];
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const view = await request(current, event.submitter.value);
    if (user === current) show(view);
  } catch (error) {
    if (user === current) showError(error);
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
};
${loginScript(firebase)}
</script>
</html>`;
}

export function createConfirmationHttp({ auth, firebase, issuer, gate, isRevoked }: {
  auth: Auth;
  firebase: FirebaseWebConfig;
  issuer: string;
  gate: ConfirmationGate;
  isRevoked: (uid: string) => Promise<boolean>;
}) {
  return async function confirm(request: Request, id: string, writable: boolean) {
    if (request.method === 'GET') {
      const nonce = opaque();
      return browserResponse({ markup: page(nonce, firebase), nonce, firebase });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
    if (request.headers.get('origin') !== issuer) return Response.json({ error: 'invalid_origin' }, { status: 403 });
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      return Response.json({ error: 'unsupported_media_type' }, { status: 415 });
    }
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    const identity = token && await auth.verifyIdToken(token, true).catch(() => null);
    if (!identity || !['google.com', 'password'].includes(identity.firebase.sign_in_provider) || await isRevoked(identity.uid)) {
      return Response.json({ error: 'access_denied' }, { status: 401 });
    }
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: 'invalid_request' }, { status: 400 });
    const decision = parsed.data;
    if (decision.action === 'approve' && !writable) return Response.json({ error: 'read_only' }, { status: 403 });
    try {
      if (decision.action === 'approve') await gate.approve(id, { uid: identity.uid, spaceNameConfirmation: decision.spaceNameConfirmation });
      if (decision.action === 'cancel') await gate.cancel(id, identity.uid);
      return Response.json(await gate.inspect(id, identity.uid));
    } catch (error) {
      if (!(error instanceof ToolError)) throw error;
      const code = error.details.code;
      if (code === 'confirmation_not_found' || code === 'confirmation_mismatch') {
        return Response.json({ error: 'confirmation_not_found' }, { status: 404 });
      }
      return Response.json({ error: code }, { status: 409 });
    }
  };
}
