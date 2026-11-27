// エミュレータ向けの軽量 TCP プロキシ。テストで同時編集の到着順を確定させるために使う。
import net from 'node:net';
import { FIRESTORE_PORT, HOST } from './emulator';

export interface HoldProxy {
  readonly port: number;
  hold(): void;
  release(): void;
  close(): Promise<void>;
}

export async function startHoldProxy(targetPort = FIRESTORE_PORT): Promise<HoldProxy> {
  const sockets = new Set<net.Socket>();
  const pumps = new Set<() => void>();
  let held = false;

  const forward = (from: net.Socket, to: net.Socket) => {
    const queue: (Buffer | null)[] = [];
    const pump = () => {
      if (held) return;
      while (queue.length > 0) {
        const item = queue.shift()!;
        if (to.destroyed) return;
        if (item === null) to.end();
        else to.write(item);
      }
    };
    pumps.add(pump);
    const push = (data: Buffer | null) => {
      queue.push(data);
      if (!held) pump();
    };
    from.on('data', (data: Buffer) => push(data));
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
    forward(client, upstream);
    forward(upstream, client);
  });

  await new Promise<void>((resolve) => server.listen(0, HOST, resolve));

  return {
    port: (server.address() as net.AddressInfo).port,
    hold: () => {
      held = true;
    },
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
