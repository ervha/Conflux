import { createInterface } from 'node:readline';
import { stdin, stdout, stderr, argv } from 'node:process';
import { z } from 'zod';
import { capabilities, createCore, RequestError, type Access } from '@/mcp/core';
import { openJsonStore } from './jsonStore';

const versions = ['2025-11-25', '2025-06-18'];
const serverInfo = { name: 'conflux', version: '0.1.0' };
const requestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});
const initializeSchema = z.object({
  protocolVersion: z.string(),
  capabilities: z.record(z.string(), z.unknown()),
  clientInfo: z.object({ name: z.string(), version: z.string() }),
});
const access: Access = {
  uid: 'local',
  scopes: new Set(['read', 'write']),
  usage: { available: true, dailyLimit: null },
};

async function write(message: unknown) {
  await new Promise<void>((resolve, reject) => {
    stdout.write(JSON.stringify(message) + '\n', (error) => error ? reject(error) : resolve());
  });
}

function rpcError(id: string | number | null, error: RequestError) {
  return write({ jsonrpc: '2.0', id, error: { code: error.code, message: error.message, data: error.data } });
}

async function serve(storeFile: string, seedFile?: string) {
  const dispatch = createCore(await openJsonStore(storeFile, seedFile));
  let state: 'new' | 'initializing' | 'ready' = 'new';
  for await (const line of createInterface({ input: stdin, crlfDelay: Infinity })) {
    let input: unknown;
    try {
      input = JSON.parse(line);
    } catch {
      await rpcError(null, new RequestError(-32700, 'Parse error'));
      continue;
    }
    const request = requestSchema.safeParse(input);
    if (!request.success) {
      await rpcError(null, new RequestError(-32600, 'Invalid request'));
      continue;
    }
    const { id, method, params } = request.data;
    if (id === undefined) {
      if (method === 'notifications/initialized' && state === 'initializing') state = 'ready';
      continue;
    }

    try {
      let result: unknown;
      if (method === 'initialize') {
        const initialization = initializeSchema.safeParse(params);
        if (state !== 'new' || !initialization.success) throw new RequestError(-32602, 'Invalid initialization');
        const requested = initialization.data.protocolVersion;
        const protocolVersion = versions.includes(requested) ? requested : versions[0];
        result = { protocolVersion, capabilities, serverInfo };
        state = 'initializing';
      } else if (method === 'ping') {
        result = {};
      } else {
        if (state !== 'ready') throw new RequestError(-32000, 'Server not initialized');
        result = await dispatch(method, params, access);
      }
      await write({ jsonrpc: '2.0', id, result });
    } catch (error) {
      if (error instanceof RequestError) await rpcError(id, error);
      else await rpcError(id, new RequestError(-32603, 'Internal error'));
    }
  }
}

const [, , storeFile, seedFile, ...extraArgs] = argv;
if (!storeFile || extraArgs.length > 0) {
  stderr.write('Usage: node stdio.js <store.json> [initial-space.json|.conflux]\n');
  process.exitCode = 1;
} else {
  try {
    await serve(storeFile, seedFile);
  } catch (error) {
    stderr.write(`Conflux MCP: ${error instanceof Error ? error.message : 'Startup failed'}\n`);
    process.exitCode = 1;
  }
}
