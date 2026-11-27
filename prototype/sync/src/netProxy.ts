// エミュレータとの間に入れる TCP プロキシ。往復遅延を加え、流れたバイト数を数える。
// 帯域の制限、パケット損失、揺らぎは再現しない。
import net from 'node:net';
import { FIRESTORE_PORT, HOST } from './emulator.ts';

export interface DelayProxy {
  port: number;
  /** サーバーからクライアントへ流れた累計バイト数。 */
  down(): number;
  up(): number;
  /** 両方向の転送を止める（接続は切らない）。release() で、たまった分を順に流す。 */
  hold(): void;
  release(): void;
  close(): Promise<void>;
}

export async function startProxy(rttMs: number, targetPort = FIRESTORE_PORT): Promise<DelayProxy> {
  const oneWay = rttMs / 2;
  let down = 0;
  let up = 0;
  const sockets = new Set<net.Socket>();
  const pumps = new Set<() => void>();
  let held = false;

  const forward = (from: net.Socket, to: net.Socket, count: (n: number) => void) => {
    const queue: { due: number; data: Buffer | null }[] = [];
    let timer: NodeJS.Timeout | undefined;
    // 1本の待ち行列から順に送るので、到着順は入れ替わらない。
    const pump = () => {
      clearTimeout(timer);
      timer = undefined;
      if (held) return;
      while (queue.length && queue[0]!.due <= performance.now() + 0.5) {
        const item = queue.shift()!;
        if (to.destroyed) return;
        if (item.data === null) to.end();
        else to.write(item.data);
      }
      if (queue.length) timer = setTimeout(pump, Math.max(0, queue[0]!.due - performance.now()));
    };
    pumps.add(pump);
    const push = (data: Buffer | null) => {
      queue.push({ due: performance.now() + oneWay, data });
      if (!timer) {
        if (oneWay === 0) pump();
        else timer = setTimeout(pump, oneWay);
      }
    };
    from.on('data', (data: Buffer) => {
      count(data.length);
      push(data);
    });
    from.on('end', () => push(null));
    from.on('error', () => to.destroy());
  };

  const server = net.createServer((client) => {
    const upstream = net.connect(targetPort, HOST);
    for (const s of [client, upstream]) {
      sockets.add(s);
      s.setNoDelay(true);
      s.on('close', () => sockets.delete(s));
    }
    forward(client, upstream, (n) => (up += n));
    forward(upstream, client, (n) => (down += n));
  });
  await new Promise<void>((resolve) => server.listen(0, HOST, resolve));

  return {
    port: (server.address() as net.AddressInfo).port,
    down: () => down,
    up: () => up,
    hold: () => void (held = true),
    release: () => {
      held = false;
      for (const pump of pumps) pump();
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
