// 実際の回線断の代わりに、クライアント A の通信だけを止めるプロキシ。ブラウザからは、
// SDK やブラウザのオフライン表示とは関係なく、通信そのものが途絶えたように見える（navigator.onLine は true のまま）。
//
//   reset     : 張っている接続をすべて切り、新しい接続も受け付けてすぐ切る（ケーブルを抜いて相手が RST を返す場合に近い）
//   blackhole : 接続は切らず、両方向のデータを止める。新しい接続も受け付けるだけで流さない。
//               restore で、たまった分を順に流す（Wi-Fi が一時的に届かなくなり、TCP が再送で持ち直す場合に近い）
//
// 2つの使い方がある。
//   - HTTP の CONNECT プロキシ（Chrome の --proxy-server。ステージングの HTTPS に使う）
//   - 固定の接続先への TCP 転送（エミュレータ。SDK の接続先のポートをこちらに向ける）
import net from 'node:net';

export type CutKind = 'reset' | 'blackhole';

export interface CutProxy {
  port: number;
  cut(kind: CutKind): void;
  restore(): void;
  /** プロキシを起動してからの累計（接続の数、切断中に切った接続の数）と、いま張っている接続の数。 */
  stats(): { connections: number; open: number; refusedWhileCut: number };
  close(): Promise<void>;
}

interface Pipe {
  client: net.Socket;
  upstream?: net.Socket;
  queued: { to: 'client' | 'upstream'; data: Buffer }[];
}

export async function startCutProxy(fixedTarget?: { host: string; port: number }): Promise<CutProxy> {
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

    // CONNECT host:port HTTP/1.1 を読むまでためる。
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
        if (rest.length) send(pipe, 'upstream', rest);
        flush(pipe);
      });
    };
    client.on('data', onHead);
  });

  const flush = (pipe: Pipe) => {
    if (state === 'blackhole') return;
    while (pipe.queued.length) {
      const item = pipe.queued[0]!;
      const socket = item.to === 'client' ? pipe.client : pipe.upstream;
      if (!socket) return;
      pipe.queued.shift();
      if (!socket.destroyed) socket.write(item.data);
    }
  };

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    port: (server.address() as net.AddressInfo).port,
    cut(kind) {
      state = kind;
      if (kind === 'reset') for (const pipe of [...pipes]) {
        pipe.client.resetAndDestroy();
        pipe.upstream?.destroy();
        pipes.delete(pipe);
      }
    },
    restore() {
      state = 'pass';
      for (const pipe of pipes) flush(pipe);
    },
    stats: () => ({ connections, open: pipes.size, refusedWhileCut }),
    close: () => new Promise<void>((resolve) => {
      for (const pipe of [...pipes]) destroy(pipe);
      server.close(() => resolve());
    }),
  };
}
