import type { FirebaseWebConfig } from './oauth/consent.ts';

export function html(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export const loginMarkup = `  <section id="login" aria-label="ログイン">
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
`;

export function browserStyle(nonce: string) {
  return `<style nonce="${nonce}">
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
`;
}

export function loginScript(firebase: FirebaseWebConfig) {
  const config = JSON.stringify(firebase).replaceAll('<', '\\u003c');
  return `try {
  const [app, sdk] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js'),
  ]);
  const auth = sdk.initializeAuth(app.initializeApp(${config}), {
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
    google.disabled = emailSubmit.disabled = false;
    account.textContent = user?.email ?? '';
    status.textContent = '';
    password.value = '';
    onUser(user);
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
`;
}

export function browserResponse(input: { markup: string; nonce: string; firebase: FirebaseWebConfig }) {
  const { markup, nonce, firebase } = input;
  return new Response(markup, { headers: {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/html; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': [
      "default-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
      `script-src 'nonce-${nonce}' https://www.gstatic.com https://apis.google.com`,
      `style-src 'nonce-${nonce}'`,
      "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
      `frame-src https://${firebase.authDomain}`,
    ].join('; '),
  } });
}
