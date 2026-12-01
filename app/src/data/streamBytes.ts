function concatUint8Arrays(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export class StreamSizeError extends Error {}

export async function readStreamBytes(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes?: number,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (maxBytes !== undefined && total > maxBytes) {
      void reader.cancel().catch(() => undefined);
      throw new StreamSizeError(`展開後のデータサイズが上限 (${Math.floor(maxBytes / (1024 * 1024))} MiB) を超えています。`);
    }
    chunks.push(new Uint8Array(value));
  }
  return concatUint8Arrays(chunks);
}
