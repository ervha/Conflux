import { describe, expect, it } from 'vitest';
import { isRedirect, matchesRedirect, parseClient } from '../../mcp-server/src/oauth/protocol.ts';
import { isPublicAddress } from '../../mcp-server/src/oauth/client-metadata.ts';

describe('CIMD destination policy', () => {
  it.each(['127.0.0.1', '10.0.0.1', '169.254.169.254', '100.100.100.200', '192.168.1.1',
    '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1', '2002::1'])('rejects %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(['8.8.8.8', '2606:4700:4700::1111'])('allows %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
});

describe('OAuth redirect matching', () => {
  it('accepts a dynamic port on the registered HTTP loopback callback', () => {
    const registered = 'http://127.0.0.1/callback?source=app';
    const requested = 'http://127.0.0.1:43118/callback?source=app';
    expect(isRedirect(requested)).toBe(true);
    expect(matchesRedirect(registered, requested)).toBe(true);
    expect(matchesRedirect(registered, requested.replace('/callback', '/other'))).toBe(false);
    expect(matchesRedirect(registered, requested.replace('127.0.0.1', 'localhost'))).toBe(false);
    expect(matchesRedirect(registered, requested.replace('source=app', 'source=other'))).toBe(false);
    expect(matchesRedirect('https://example.test/callback', 'https://example.test:8443/callback')).toBe(false);
  });
});

describe('CIMD client capabilities', () => {
  const id = 'https://client.example.test/client.json';
  const client = {
    client_id: id,
    client_name: 'MCP client',
    redirect_uris: ['http://127.0.0.1/callback'],
    grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:device_code'],
    token_endpoint_auth_method: 'none',
  };

  it('allows clients that can use the authorization code flow alongside other grant types', () => {
    expect(parseClient(client, id).redirects).toEqual(client.redirect_uris);
  });

  it('requires the metadata to identify the requested document', () => {
    expect(() => parseClient(client, 'https://other.example.test/client.json')).toThrow('invalid_client');
  });
});
