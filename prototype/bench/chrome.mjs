// Chrome DevTools Protocol を使う最小限の操作。追加の依存は使わない（Node の WebSocket を使う）。
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_PATH ?? 'google-chrome';
const PORT = Number(process.env.BENCH_PORT ?? 4817);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const BASE_URL = `http://127.0.0.1:${PORT}/`;
export const VIEWPORT = { width: 1600, height: 900 };

/** ビルド済みの dist/ を配信する（先に npm run build が必要）。 */
export async function startPreview() {
  const server = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  // 同じポートに別のサーバーが残っていると、古いビルドを測ってしまうので、起動直後の終了を先に確かめる
  await new Promise((r) => setTimeout(r, 1000));
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (server.exitCode !== null) throw new Error('vite preview を起動できません（同じポートが使用中の可能性）');
    try {
      if ((await fetch(BASE_URL)).ok) return () => server.kill();
    } catch {
      // 起動待ち
    }
  }
  server.kill();
  throw new Error('vite preview が応答しません');
}

export async function launchChrome() {
  const profile = mkdtempSync(join(process.env.BENCH_PROFILE_ROOT ?? tmpdir(), 'connect-bench-'));
  const child = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--disable-extensions',
      '--enable-precise-memory-info',
      ...(process.env.CHROME_ARGS?.split(' ').filter(Boolean) ?? []),
      `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const endpoint = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`Chrome が起動しません\n${log}`)), 20_000);
    child.stderr.on('data', (chunk) => {
      log += chunk;
      const match = log.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
  });

  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id === undefined) {
      for (const listener of listeners) listener(message);
      return;
    }
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  async function openPage(url) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const messages = [];
    const listener = (event) => {
      if (event.sessionId !== sessionId) return;
      if (event.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(event.params.type)) {
        messages.push(event.params.args.map((a) => a.value ?? a.description).join(' '));
      }
      if (event.method === 'Runtime.exceptionThrown') {
        messages.push(event.params.exceptionDetails.exception?.description ?? event.params.exceptionDetails.text);
      }
    };
    listeners.add(listener);
    const call = (method, params) => send(method, params, sessionId);
    await call('Runtime.enable');
    await call('Page.enable');
    await call('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url });

    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    const waitFor = async (expression, timeoutMs = 180_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          if (await evaluate(expression)) return;
        } catch {
          // ページの読み込み中
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`時間切れ: ${expression}\n${messages.join('\n')}`);
    };
    const close = async () => {
      listeners.delete(listener);
      await send('Target.closeTarget', { targetId });
    };
    return { call, evaluate, waitFor, close, messages };
  }

  const version = await send('Browser.getVersion');
  const close = async () => {
    socket.close();
    child.kill();
    await new Promise((r) => child.once('exit', r));
    rmSync(profile, { recursive: true, force: true });
  };
  return { openPage, version, close };
}
