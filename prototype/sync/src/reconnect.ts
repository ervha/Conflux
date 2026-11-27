// 再接続の後、購読がサーバーの内容に戻らず、他の人の変更も届かないことがある（bench/reconnect-probe.ts）。
// エミュレータと SDK のどちらが原因かは分かっていない。
// 観察した範囲では、購読の張り直しでは回復せず、接続をもう一度切り直すと回復した。
import { disableNetwork, enableNetwork, type Firestore } from 'firebase/firestore';

export async function reconnect(
  db: Firestore, recovered: () => boolean, { graceMs = 2000, attempts = 5 } = {},
): Promise<{ extraToggles: number }> {
  await enableNetwork(db);
  for (let extraToggles = 0; extraToggles <= attempts; extraToggles++) {
    const deadline = Date.now() + graceMs;
    while (Date.now() < deadline) {
      if (recovered()) return { extraToggles };
      await new Promise((r) => setTimeout(r, 20));
    }
    await disableNetwork(db);
    await enableNetwork(db);
  }
  throw new Error('did not reconnect');
}
