// 回線断を再現するプロキシ（G0 ハーネスと同じ方式。navigator.onLine は true のまま通信だけを止める）。
import net from 'node:net';

export type CutKind = 'reset' | 'blackhole';

export interface CutProxy {
  readonly port: number;
  cut(kind: CutKind): void;
  restore(): void;
  stats(): { readonly connections: number; readonly open: number; readonly refusedWhileCut: number };
  close(): Promise<void>;
}

interface Pipe {
  readonly client: net.Socket;
  upstream?: net.Socket;
  readonly queued: { readonly to: 'client' | 'upstream'; readonly data: Buffer }[];
}

export async function startCutProxy(fixedTarget?: { readonly host: string; readonly port: number }): Promise<CutProxy> {
  let state: 'pass' | CutKind = 'pass';
  const pipes = new Set<Pipe>();
  let connections = 0;
  let refusedWhileCut = 0;

  const send = (pipe: Pipe, to: 'client' | 'upstream', data: Buffer) => {
    const socket = to === 'client' ? pipe.client : pipe.upstream;
    if (state === 'blackhole' || !socket) pipe.queued.push({ to, data });
    else if (!socket.destroyed) socket.write(data);
  };

  const destroy = (pipe: Pipe) => {
    pipe.client.destroy();
    pipe.upstream?.destroy();
    pipes.delete(pipe);
  };

  const flush = (pipe: Pipe) => {
    if (state === 'blackhole') return;
    while (pipe.queued.length > 0) {
      const item = pipe.queued[0]!;
      const socket = item.to === 'client' ? pipe.client : pipe.upstream;
      if (!socket) return;
      pipe.queued.shift();
      if (!socket.destroyed) socket.write(item.data);
    }
  };

  const connectUpstream = (pipe: Pipe, host: string, port: number, onReady: () => void) => {
    const upstream = net.connect(port, host, onReady);
    upstream.setNoDelay(true);
    pipe.upstream = upstream;
    upstream.on('data', (data: Buffer) => send(pipe, 'client', data));
    upstream.on('error', () => destroy(pipe));
    upstream.on('close', () => destroy(pipe));
  };

  const server = net.createServer((client) => {
    connections += 1;
    client.setNoDelay(true);
    if (state === 'reset') {
      refusedWhileCut += 1;
      client.resetAndDestroy();
      return;
    }

    const pipe: Pipe = { client, queued: [] };
    pipes.add(pipe);
    client.on('error', () => destroy(pipe));
    client.on('close', () => destroy(pipe));

    if (fixedTarget) {
      client.on('data', (data: Buffer) => send(pipe, 'upstream', data));
      connectUpstream(pipe, fixedTarget.host, fixedTarget.port, () => flush(pipe));
      return;
    }

    let head = Buffer.alloc(0);
    const onHead = (data: Buffer) => {
      head = Buffer.concat([head, data]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      client.off('data', onHead);
      const match = /^CONNECT ([^:\s]+):(\d+) HTTP\/1\.[01]/.exec(head.subarray(0, end).toString('latin1'));
      if (!match) {
        client.end('HTTP/1.1 405 Method Not Allowed\r\n\r\n');
        return;
      }
      const rest = head.subarray(end + 4);
      client.on('data', (more: Buffer) => send(pipe, 'upstream', more));
      connectUpstream(pipe, match[1]!, Number(match[2]), () => {
        send(pipe, 'client', Buffer.from('HTTP/1.1 200 Connection Established\r\n\r\n'));
        if (rest.length > 0) send(pipe, 'upstream', rest);
        flush(pipe);
      });
    };
    client.on('data', onHead);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    port: (server.address() as net.AddressInfo).port,
    cut(kind) {
      state = kind;
      if (kind === 'reset') {
        for (const pipe of [...pipes]) {
          pipe.client.resetAndDestroy();
          pipe.upstream?.destroy();
          pipes.delete(pipe);
        }
      }
    },
    restore() {
      state = 'pass';
      for (const pipe of pipes) flush(pipe);
    },
    stats: () => ({ connections, open: pipes.size, refusedWhileCut }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const pipe of [...pipes]) destroy(pipe);
        server.close(() => resolve());
      }),
  };
}
