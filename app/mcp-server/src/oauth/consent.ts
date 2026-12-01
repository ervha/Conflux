import type { Authorization, Client } from './protocol.ts';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

function html(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function consentPage(input: {
  client: Client; request: Authorization; ticket: string; nonce: string; firebase: FirebaseWebConfig;
}) {
  const { client, request, ticket, nonce, firebase } = input;
  const config = JSON.stringify(firebase).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conflux への接続を許可</title>
<style nonce="${nonce}">
  :root { color-scheme: light dark; font: 100%/1.55 system-ui, sans-serif; }
  body { margin: 0; padding: clamp(1rem, 5vw, 3rem); }
  main { max-width: 34rem; margin: 0 auto; }
  h1 { font-size: 1.65rem; margin-bottom: 1.25rem; }
  h2 { font-size: 1.15rem; margin-top: 1.5rem; }
  dd { margin: 0 0 .75rem; overflow-wrap: anywhere; }
  dt, label { font-weight: 600; }
  input, button { font: inherit; padding: .5rem .75rem; }
  input:not([type=hidden]) { display: block; box-sizing: border-box; width: 100%; margin: .25rem 0 .75rem; }
  button { cursor: pointer; margin: .25rem .4rem .25rem 0; }
  #decision { margin-top: 1.25rem; }
  :focus-visible { outline: 2px solid Highlight; outline-offset: 3px; }
</style>
<main>
  <h1>Conflux への接続を許可</h1>
  <dl>
    <dt>クライアント名（クライアントの申告）</dt><dd><bdi>${html(client.name)}</bdi></dd>
    <dt>接続先</dt><dd><bdi>${html(request.redirectUri)}</bdi></dd>
  </dl>
  <h2>許可する操作</h2>
  <ul>
    <li>アクセスできるスペースの読み取り</li>
    ${request.scope.includes('spaces:write') ? '<li>スペースや回路の作成・編集・削除</li>' : ''}
  </ul>
  ${request.scope.includes('spaces:write') ? '<p>スペースの削除とごみ箱からの完全削除には、実行時にもう一度確認が必要です。</p>' : ''}
  <section id="login" aria-label="ログイン">
    <h2>ログイン</h2>
    <button id="google" type="button" disabled>Google でログイン</button>
    <form id="email-login">
      <label for="email">メールアドレス</label>
      <input id="email" type="email" autocomplete="username" required>
      <label for="password">パスワード</label>
      <input id="password" type="password" autocomplete="current-password" required>
      <button id="email-submit" disabled>メールアドレスでログイン</button>
    </form>
  </section>
  <section id="signed-in" hidden>
    <p>ログイン中のアカウント <bdi id="account"></bdi></p>
    <button id="switch" type="button">別のアカウントに切り替える</button>
  </section>
  <p id="status" role="status">ログインを準備しています。</p>
  <form id="decision" method="post" action="/authorize/approve">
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
let auth;
form.onsubmit = async (event) => {
  event.preventDefault();
  const decision = event.submitter === cancel ? 'deny' : 'approve';
  approve.disabled = cancel.disabled = switchAccount.disabled = true;
  try {
    const body = new URLSearchParams(new FormData(form));
    body.set('decision', decision);
    if (decision === 'approve') {
      if (!auth?.currentUser) return;
      body.set('id_token', await auth.currentUser.getIdToken());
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
    approve.disabled = !auth?.currentUser;
    cancel.disabled = switchAccount.disabled = false;
  }
};
try {
  const [app, sdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js'),
  ]);
  auth = sdk.initializeAuth(app.initializeApp(${config}), {
    persistence: sdk.inMemoryPersistence,
    popupRedirectResolver: sdk.browserPopupRedirectResolver,
  });
  const login = byId('login');
  const google = byId('google');
  const emailSubmit = byId('email-submit');
  const account = byId('account');
  const signedIn = byId('signed-in');
  const password = byId('password');
  sdk.onAuthStateChanged(auth, (user) => {
    login.hidden = Boolean(user);
    signedIn.hidden = !user;
    approve.disabled = !user;
    google.disabled = emailSubmit.disabled = false;
    account.textContent = user?.email ?? '';
    status.textContent = '';
    password.value = '';
  });
  async function signIn(action) {
    google.disabled = emailSubmit.disabled = true;
    status.textContent = 'ログインしています。';
    try {
      await action();
    } catch {
      status.textContent = 'ログインできませんでした。入力内容やポップアップの設定を確認してください。';
    } finally {
      google.disabled = emailSubmit.disabled = false;
    }
  }
  google.onclick = () => {
    const provider = new sdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    void signIn(() => sdk.signInWithPopup(auth, provider));
  };
  byId('email-login').onsubmit = (event) => {
    event.preventDefault();
    void signIn(() => sdk.signInWithEmailAndPassword(auth, byId('email').value, password.value));
  };
  switchAccount.onclick = () => sdk.signOut(auth).then(() => google.focus()).catch(() => {
    status.textContent = 'アカウントを切り替えられませんでした。';
  });

} catch {
  status.textContent = 'ログインを読み込めませんでした。ページを開き直してください。';
}
</script>
</html>`;
}
