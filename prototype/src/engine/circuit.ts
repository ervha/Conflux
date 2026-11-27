// パーツ配列から、エンジンが参照する索引を作る。
import { isSendType } from './definitions.ts';
import { channelOf, type ConnectItem, type PartItem } from './model.ts';

export interface Endpoint {
  readonly part: PartItem;
  readonly connect: ConnectItem;
  readonly connectIndex: number;
}

export interface Circuit {
  /** 並び順に意味がある（送信先はこの順に深さ優先で処理する）。 */
  readonly parts: readonly PartItem[];
  readonly partById: ReadonlyMap<string, PartItem>;
  /** チャンネルごとの受信行。パーツ順、次にコネクト行順で並ぶ。 */
  readonly receiversByChannel: ReadonlyMap<number, readonly Endpoint[]>;
}

export function compileCircuit(parts: readonly PartItem[]): Circuit {
  const partById = new Map<string, PartItem>();
  const receiversByChannel = new Map<number, Endpoint[]>();
  for (const part of parts) {
    partById.set(part.id, part);
    part.connects.forEach((connect, connectIndex) => {
      if (isSendType(connect.type)) return;
      const ch = channelOf(connect);
      let list = receiversByChannel.get(ch);
      if (!list) receiversByChannel.set(ch, (list = []));
      list.push({ part, connect, connectIndex });
    });
  }
  return { parts, partById, receiversByChannel };
}
