import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { z } from 'zod';
import { createMcpHttpServer } from './httpServer.ts';

const origin = z.url({ protocol: /^https$/ }).refine((value) => new URL(value).origin === value);
const config = z.object({
  MCP_ISSUER: origin,
  MCP_WEB_ORIGIN: origin,
  MCP_INVITE_BASE_URL: z.url({ protocol: /^https$/ }).optional(),
  MCP_FIREBASE_WEB_CONFIG: z.string(),
  MCP_ALLOWED_ORIGINS: z.string().default(''),
  MCP_TRUSTED_PROXY_HOPS: z.coerce.number().int().nonnegative().default(0),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
}).parse(process.env);

const firebase = z.object({
  projectId: z.string().min(1),
  apiKey: z.string().min(1),
  authDomain: z.string().min(1),
  appId: z.string().min(1),
}).parse(JSON.parse(config.MCP_FIREBASE_WEB_CONFIG));
if (config.MCP_INVITE_BASE_URL) {
  const inviteUrl = new URL(config.MCP_INVITE_BASE_URL);
  if (inviteUrl.origin !== config.MCP_WEB_ORIGIN || inviteUrl.pathname !== '/' || inviteUrl.hash || inviteUrl.username || inviteUrl.password) {
    throw new Error('MCP_INVITE_BASE_URL must use MCP_WEB_ORIGIN with an optional query');
  }
}
const allowedOrigins = config.MCP_ALLOWED_ORIGINS.split(',').map((value) => value.trim()).filter(Boolean);
const app = initializeApp({ credential: applicationDefault(), projectId: firebase.projectId });
const server = createMcpHttpServer({
  app, firebase, issuer: config.MCP_ISSUER, inviteOrigin: config.MCP_INVITE_BASE_URL ?? config.MCP_WEB_ORIGIN,
  allowedOrigins: z.array(origin).parse(allowedOrigins),
  trustedProxyHops: config.MCP_TRUSTED_PROXY_HOPS,
});
server.listen(config.PORT, '0.0.0.0');
