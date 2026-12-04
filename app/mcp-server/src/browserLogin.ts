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

export const browserLogo = `<div class="brand" aria-label="Conflux">
  <svg viewBox="-3 0 150 144" aria-hidden="true" focusable="false">
    <rect x="0" y="6" width="62" height="48" rx="10" fill="none" stroke="#ece7db" stroke-width="4"/>
    <rect x="82" y="90" width="62" height="48" rx="10" fill="none" stroke="#ece7db" stroke-width="4"/>
    <path d="M62 30 C 96 30, 48 114, 82 114" stroke="#ece7db" stroke-width="4" fill="none" stroke-linecap="round"/>
    <circle cx="62" cy="30" r="7" fill="#c9a24d"/>
    <circle cx="82" cy="114" r="7" fill="#22201c" stroke="#ece7db" stroke-width="3.5"/>
    <circle cx="31" cy="30" r="4" fill="#ece7db"/>
    <circle cx="113" cy="114" r="4" fill="#ece7db"/>
  </svg><span>Conflux</span>
</div>`;

export function browserStyle(nonce: string) {
  return `<style nonce="${nonce}">
  :root { color-scheme: light; font: 100%/1.6 'IBM Plex Sans JP', 'Noto Sans JP', 'Noto Sans CJK JP', 'Hiragino Sans', system-ui, sans-serif; color: oklch(0.18 0.012 250); background: oklch(0.975 0.004 248); }
  * { box-sizing: border-box; }
  body { margin: 0; padding: clamp(1rem, 5vw, 3rem); }
  main { max-width: 36rem; margin: 0 auto; padding: clamp(1.25rem, 4vw, 2.5rem); background: oklch(0.996 0.002 248); border: 1px solid oklch(0.885 0.006 248); border-radius: .75rem; box-shadow: 0 4px 18px rgb(0 0 0 / .04); }
  .brand { display: flex; align-items: center; gap: .65rem; margin-bottom: 1.75rem; font-size: 1.125rem; font-weight: 600; }
  .brand svg { width: 2.5rem; height: 2.5rem; padding: .35rem; border-radius: .5rem; background: #22201c; }
  h1 { margin: 0 0 1.5rem; font-size: 1.5rem; line-height: 1.4; }
  h2 { margin: 1.5rem 0 .75rem; font-size: 1.0625rem; }
  dl { margin: 0; padding: 1rem; background: oklch(0.955 0.005 248); border-radius: .5rem; }
  dt, label { font-size: .875rem; font-weight: 600; }
  dt { color: oklch(0.46 0.01 250); }
  dd { margin: .2rem 0 1rem; overflow-wrap: anywhere; }
  dd:last-child { margin-bottom: 0; }
  ul { margin: 0; padding-left: 1.5rem; }
  p { overflow-wrap: anywhere; }
  input, button { font: inherit; border-radius: .5rem; }
  input:not([type=hidden]):not([type=radio]) { display: block; width: 100%; margin: .25rem 0 .75rem; padding: .625rem .75rem; color: inherit; background: white; border: 1px solid oklch(0.865 0.008 248); }
  fieldset { margin: 0 0 1rem; padding: 0; border: 0; }
  legend { font-size: 1.0625rem; font-weight: 600; margin-bottom: .75rem; }
  .scope-option { display: block; margin: .5rem 0; }
  .scope-option input { margin-right: .35rem; }
  button { padding: .625rem 1rem; color: oklch(0.22 0.012 250); background: oklch(0.948 0.005 248); border: 1px solid oklch(0.885 0.006 248); cursor: pointer; margin: .25rem .4rem .25rem 0; }
  button:hover:not(:disabled) { background: oklch(0.935 0.007 248); }
  button:disabled { opacity: .5; cursor: not-allowed; }
  #approve, #confirmation button[value=approve] { color: oklch(0.985 0.002 248); background: oklch(0.24 0.015 250); border-color: oklch(0.24 0.015 250); }
  #approve:hover:not(:disabled), #confirmation button[value=approve]:hover:not(:disabled) { background: oklch(0.32 0.015 250); }
  #login, #signed-in, #confirmation, #decision { margin-top: 1.5rem; padding-top: 1.25rem; border-top: 1px solid oklch(0.885 0.006 248); }
  #login h2, #confirmation h2 { margin-top: 0; }
  #email-login { margin-top: 1rem; }
  #status { color: oklch(0.46 0.01 250); font-size: .875rem; }
  #status:empty { display: none; }
  [hidden] { display: none !important; }
  :focus-visible { outline: 2px solid oklch(0.47 0.12 248); outline-offset: 3px; }
  @media (max-width: 480px) { #decision button, #confirmation button { width: 100%; margin: .25rem 0; } }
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
