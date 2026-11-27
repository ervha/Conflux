// Chrome DevTools Protocol の最小限の操作（試作Aの bench/chrome.mjs と同じ方式。追加の依存なし）。
// クライアントごとに Chrome を別のプロファイルで起動する。A だけをプロキシ経由にできる。
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'google-chrome';

export interface Page {
  evaluate<T = any>(expression: string): Promise<T>;
  call(method: string, params?: object): Promise<any>;
  messages: string[];
}

export interface Browser {
  version: string;
  open(url: string): Promise<Page>;
  close(): Promise<void>;
}

export async function launchChrome(name: string, extraArgs: string[] = []): Promise<Browser> {
  const profile = mkdtempSync(join(process.env.G0_PROFILE_ROOT ?? tmpdir(), `g0-${name}-`));
  const child: ChildProcess = spawn(CHROME, [
    process.env.G0_HEADFUL ? '' : '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    // バックグラウンドのタブとして間引かれないようにする（タブの裏返しは別の条件として扱う）。
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    ...extraArgs,
    'about:blank',
  ].filter(Boolean), { stdio: ['ignore', 'ignore', 'pipe'] });

  const endpoint = await new Promise<string>((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`Chrome が起動しません\n${log}`)), 20_000);
    child.stderr!.on('data', (chunk) => {
      log += chunk;
      const match = log.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]!);
      }
    });
  });

  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 0;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const listeners = new Set<(message: any) => void>();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data));
    if (message.id === undefined) {
      for (const listener of listeners) listener(message);
      return;
    }
    const entry = pending.get(message.id)!;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  };
  const send = (method: string, params: object = {}, sessionId?: string) =>
    new Promise<any>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const { product } = await send('Browser.getVersion');

  return {
    version: product,
    async open(url) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const messages: string[] = [];
      listeners.add((event) => {
        if (event.sessionId !== sessionId) return;
        if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) {
          messages.push(`${new Date().toISOString()} ${event.params.args.map((a: any) => a.value ?? a.description).join(' ')}`);
        }
        if (event.method === 'Runtime.exceptionThrown') {
          messages.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
        }
      });
      const call = (method: string, params?: object) => send(method, params, sessionId);
      await call('Runtime.enable');
      await call('Page.enable');
      await call('Network.enable');
      await call('Page.navigate', { url });
      const evaluate = async (expression: string) => {
        const { result, exceptionDetails } = await call('Runtime.evaluate', {
          expression, awaitPromise: true, returnByValue: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      };
      for (let i = 0; i < 200; i++) {
        try {
          if (await evaluate('globalThis.g0Ready === true')) return { evaluate, call, messages };
        } catch {
          // 読み込み中
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`ページが準備できません: ${messages.join('\n')}`);
    },
    async close() {
      try {
        await Promise.race([send('Browser.close'), new Promise((r) => setTimeout(r, 3000))]);
      } catch {
        // 終了済み
      }
      const exited = child.exitCode !== null
        ? Promise.resolve()
        : new Promise((r) => child.once('exit', r));
      child.kill('SIGKILL');
      socket.close();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      // 終了直後も子プロセスが書き込むことがあるので、消せなくても止めない（プロファイルは一時的な場所）。
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (error) {
        console.warn(`プロファイルを消せませんでした: ${profile}: ${error}`);
      }
    },
  };
}
