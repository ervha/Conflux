// Chrome DevTools Protocol の最小限の操作（G0 ハーネスを出発点に再読み込みサポートを追加）。
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME_PATH ?? 'google-chrome';

export interface Page {
  evaluate<T = unknown>(expression: string): Promise<T>;
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  reload(): Promise<void>;
  readonly messages: string[];
}

export interface Browser {
  readonly version: string;
  open(url: string): Promise<Page>;
  close(): Promise<void>;
}

interface CdpMessage {
  id?: number;
  method?: string;
  sessionId?: string;
  error?: { message: string };
  result?: unknown;
  params?: Record<string, unknown>;
}

export async function launchChrome(name: string, extraArgs: string[] = []): Promise<Browser> {
  const profile = mkdtempSync(join(process.env.G1_PROFILE_ROOT ?? tmpdir(), `g1-${name}-`));
  const child: ChildProcess = spawn(
    CHROME,
    [
      process.env.G1_HEADFUL ? '' : '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      ...extraArgs,
      'about:blank',
    ].filter(Boolean),
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  const endpoint = await new Promise<string>((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error(`Chrome が起動しません\n${log}`)), 20_000);
    child.stderr!.on('data', (chunk: Buffer) => {
      log += chunk.toString();
      const match = log.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]!);
      }
    });
  });

  const socket = new WebSocket(endpoint);
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.onerror = () => reject(new Error('CDP WebSocket 接続に失敗しました'));
  });

  let nextId = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  const listeners = new Set<(message: CdpMessage) => void>();

  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data)) as CdpMessage;
    if (message.id === undefined) {
      for (const listener of listeners) listener(message);
      return;
    }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  };

  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const versionResult = (await send('Browser.getVersion')) as { product: string };

  return {
    version: versionResult.product,
    async open(url) {
      const { targetId } = (await send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
      const { sessionId } = (await send('Target.attachToTarget', { targetId, flatten: true })) as {
        sessionId: string;
      };
      const messages: string[] = [];

      listeners.add((event) => {
        if (event.sessionId !== sessionId) return;
        if (
          event.method === 'Runtime.consoleAPICalled' &&
          typeof event.params?.type === 'string' &&
          ['error', 'warning'].includes(event.params.type)
        ) {
          const args = Array.isArray(event.params.args)
            ? event.params.args.map((a: { value?: unknown; description?: string }) => String(a.value ?? a.description ?? ''))
            : [];
          messages.push(`${new Date().toISOString()} ${args.join(' ')}`);
        }
        if (event.method === 'Runtime.exceptionThrown') {
          const details = event.params?.exceptionDetails as {
            text?: string;
            exception?: { description?: string };
          };
          messages.push(details?.exception?.description ?? details?.text ?? 'exception');
        }
      });

      const call = (method: string, params?: Record<string, unknown>) => send(method, params, sessionId);
      await call('Runtime.enable');
      await call('Page.enable');
      await call('Network.enable');

      const evaluate = async <T = unknown>(expression: string): Promise<T> => {
        const res = (await call('Runtime.evaluate', {
          expression,
          awaitPromise: true,
          returnByValue: true,
        })) as {
          result: { value?: T };
          exceptionDetails?: { text?: string; exception?: { description?: string } };
        };
        if (res.exceptionDetails) {
          throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluate failed');
        }
        return res.result.value as T;
      };

      const waitReady = async () => {
        for (let i = 0; i < 200; i++) {
          try {
            if (await evaluate<boolean>('globalThis.g1Ready === true')) return;
          } catch {
            // 読み込み中
          }
          await new Promise((r) => setTimeout(r, 50));
        }
        throw new Error(`ページが準備できません: ${messages.join('\n')}`);
      };

      await call('Page.navigate', { url });
      await waitReady();

      return {
        evaluate,
        call,
        messages,
        async reload() {
          await evaluate('globalThis.g1Ready = false');
          await call('Page.reload', {});
          await waitReady();
        },
      };
    },
    async close() {
      try {
        await Promise.race([send('Browser.close'), new Promise((r) => setTimeout(r, 3000))]);
      } catch {
        // 終了済み
      }
      const exited =
        child.exitCode !== null
          ? Promise.resolve()
          : new Promise<void>((r) => {
              child.once('exit', () => r());
            });
      child.kill('SIGKILL');
      socket.close();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch (error) {
        console.warn(`プロファイルを消せませんでした: ${profile}: ${String(error)}`);
      }
    },
  };
}
