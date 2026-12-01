import { z } from 'zod';
import { canCreateCloudSpace, type AuthState } from '@/data/authState';
import { OrderKeyError } from '@/data/orderKey';
import { readResource, resourceList, resourceTemplates } from './resources';
import { type ConfirmationGate } from './confirmation';
import { destructiveTools, inviteTools, spaceCreationTools, tools, type Scope } from './tools';
import { ToolError, type SpaceStore } from './storage';

export interface Access {
  readonly uid: string;
  readonly auth?: Exclude<AuthState, { kind: 'guest' }>;
  readonly clientId?: string | null;
  readonly scopes: ReadonlySet<Scope>;
  // The usage-control layer owns quota accounting and supplies the decision for this request.
  readonly usage: { readonly available: boolean; readonly dailyLimit: number | null };
}

export interface CoreOptions {
  readonly confirmationGate?: ConfirmationGate;
  readonly onToolDenied?: (scope: Scope) => never;
  readonly runTool?: (call: {
    name: string;
    scope: Scope;
    args: Record<string, unknown>;
    execute: () => Promise<ReturnType<typeof toolResult>>;
  }) => Promise<ReturnType<typeof toolResult>>;
}

export class RequestError extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

const toolCall = z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).optional() });
const resourceRead = z.object({ uri: z.string() });

function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new RequestError(-32602, 'Invalid params', parsed.error.issues);
  return parsed.data;
}

function allowed(access: Access, scope: Scope) {
  return access.usage.available && access.scopes.has(scope);
}

function toolResult(data: unknown, isError = false) {
  const structuredContent = isError ? { error: data } : { result: data };
  return { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent, isError };
}

export const capabilities = { tools: {}, resources: {} };

export function createCore(store: SpaceStore, options?: CoreOptions) {
  const confirmationGate = options?.confirmationGate;
  const common = Object.entries({
    ...tools,
    ...(store.invites && inviteTools(store.invites)),
    ...(confirmationGate && destructiveTools(confirmationGate, store.spaceDeletion)),
  });
  const withCreation = store.spaceCreation
    ? [...common, ...Object.entries(spaceCreationTools(store.spaceCreation))]
    : common;

  return async (method: string, params: unknown, access: Access): Promise<unknown> => {
    const mayCreate = access.auth && access.auth.uid === access.uid && canCreateCloudSpace(access.auth);
    const available = mayCreate ? withCreation : common;
    switch (method) {
      case 'tools/list':
        return { tools: available
          .filter(([, tool]) => allowed(access, tool.scope))
          .map(([name, { description, inputSchema, annotations }]) => ({ name, description, inputSchema, annotations })) };
      case 'tools/call': {
        const call = parse(toolCall, params);
        const tool = available.find(([name]) => name === call.name)?.[1];
        if (!tool) throw new RequestError(-32602, 'Unknown tool');
        if (!allowed(access, tool.scope)) {
          options?.onToolDenied?.(tool.scope);
          return toolResult({ code: 'access_denied', message: 'このツールを利用できません。' }, true);
        }
        const args = call.arguments ?? {};
        const execute = async () => {
          try {
            return toolResult(await tool.call(args, { store, uid: access.uid, clientId: access.clientId ?? null }));
          } catch (error) {
            if (error instanceof ToolError) return toolResult(error.details, true);
            if (error instanceof OrderKeyError) {
              return toolResult({ code: 'invalid_order_key', message: error.message }, true);
            }
            return toolResult({ code: 'tool_execution_failed', message: `${call.name} の実行中にエラーが発生しました。` }, true);
          }
        };
        return options?.runTool ? options.runTool({ name: call.name, scope: tool.scope, args, execute }) : execute();
      }
      case 'resources/list':
        return { resources: allowed(access, 'read') ? resourceList : [] };
      case 'resources/templates/list':
        return { resourceTemplates: allowed(access, 'read') ? resourceTemplates : [] };
      case 'resources/read': {
        if (!allowed(access, 'read')) throw new RequestError(-32000, 'Access denied');
        const { uri } = parse(resourceRead, params);
        const resource = readResource(uri);
        if (!resource) throw new RequestError(-32002, 'Resource not found', { uri });
        return { contents: [resource] };
      }
      default:
        throw new RequestError(-32601, 'Method not found');
    }
  };
}
