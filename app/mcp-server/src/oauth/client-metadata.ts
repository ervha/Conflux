import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { OAuthError, parseClient } from './protocol.ts';

const nonPublic = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
] satisfies [string, number][]) nonPublic.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] satisfies [string, number][]) nonPublic.addSubnet(address, prefix, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return !nonPublic.check(address, 'ipv4');
  return family === 6 && globalV6.check(address, 'ipv6') && !nonPublic.check(address, 'ipv6');
}

const maxBytes = 16_384;

async function readDocument(url: URL, signal: AbortSignal): Promise<unknown> {
  // Resolve once and pin the validated address while keeping the hostname for TLS.
  const addresses = await lookup(url.hostname, { all: true });
  const destination = addresses[0];
  if (!destination || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new OAuthError('invalid_client');
  }
  return new Promise((resolve, reject) => {
    const outgoing = request(url, {
      agent: false,
      signal,
      lookup: (_hostname, options, callback) => {
        if (options.all) callback(null, addresses);
        else callback(null, destination.address, destination.family);
      },
      headers: { accept: 'application/json' },
    }, (response) => {
      response.on('error', reject);
      if (response.statusCode !== 200 ||
        response.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
        response.destroy(new OAuthError('invalid_client'));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxBytes) response.destroy(new OAuthError('invalid_client'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        try {
          resolve(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))));
        } catch (error) {
          reject(error);
        }
      });
    });
    outgoing.on('error', reject);
    outgoing.setTimeout(3000, () => outgoing.destroy(new OAuthError('invalid_client')));
    outgoing.end();
  });
}

export async function fetchClientMetadata(clientId: string) {
  const url = URL.parse(clientId);
  if (!url || url.protocol !== 'https:' || url.href !== clientId || url.pathname === '/' ||
    url.username || url.password || /[?#]/.test(clientId) || url.port ||
    !url.hostname.includes('.') || isIP(url.hostname)) throw new OAuthError('invalid_client');
  const signal = AbortSignal.timeout(3000);
  let onAbort: () => void = () => {};
  const timeout = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(new OAuthError('invalid_client'));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return parseClient(await Promise.race([readDocument(url, signal), timeout]), clientId);
  } catch {
    throw new OAuthError('invalid_client');
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
