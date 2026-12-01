import { chunkLocation, errorClass, errorCode, type TelemetryArea, type TelemetryError, type TelemetryPage } from './schema';

type FindChunk = (url: string) => string | undefined;
type SourcePosition = { url: string; line: number; column: number };

function findLocation(position: SourcePosition, findChunk: FindChunk) {
  const result = chunkLocation.safeParse({
    chunk: findChunk(position.url), line: position.line, column: position.column,
  });
  return result.data;
}

function findStackLocation(error: Error, findChunk: FindChunk) {
  if (typeof error.stack !== 'string') return undefined;
  for (const frame of error.stack.split('\n')) {
    const match = /(?:^\s*at (?:.*? \()?|^[^@\s]*@)(https?:\/\/[^\s()]+):(\d+):(\d+)\)?$/.exec(frame);
    if (!match?.[1]) continue;
    const location = findLocation({ url: match[1], line: Number(match[2]), column: Number(match[3]) }, findChunk);
    if (location) return location;
  }
  return undefined;
}

function fingerprint(details: Omit<TelemetryError, 'fingerprint'>): string {
  let hash = 0x811c9dc5;
  for (const character of JSON.stringify(details)) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function describeError({
  reason, page, area, source, findChunk,
}: {
  reason: unknown;
  page: TelemetryPage;
  area: TelemetryArea;
  source?: SourcePosition;
  findChunk: FindChunk;
}): TelemetryError {
  const exception = reason instanceof Error || reason instanceof DOMException ? reason : undefined;
  const code = errorCode.safeParse(exception && 'code' in exception ? exception.code : undefined).data;
  const location = (source && findLocation(source, findChunk))
    ?? (exception instanceof Error ? findStackLocation(exception, findChunk) : undefined);
  const details = {
    page,
    area,
    exceptionClass: errorClass.safeParse(exception instanceof DOMException ? 'DOMException' : exception?.name).data ?? 'Unknown',
    ...(code ? { code } : {}),
    ...(location ? { location } : {}),
  } satisfies Omit<TelemetryError, 'fingerprint'>;
  return { ...details, fingerprint: fingerprint(details) };
}
