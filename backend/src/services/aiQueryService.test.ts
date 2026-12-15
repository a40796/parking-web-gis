import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/env.js', () => ({
  env: {
    gemmaApiUrl: 'https://gemma.test/',
    gemmaUsername: 'u',
    gemmaPassword: 'p',
    gemmaModel: '',
    gemmaTimeoutMs: 5000,
  },
}));

const { interpretQuery } = await import('./aiQueryService.js');

describe('interpretQuery (Gemma kotonoha API)', () => {
  it('logs in, sends a JSON-schema chat, and re-logs in once on 401', async () => {
    const calls: Array<{ url: string; auth?: string; body?: Record<string, unknown> }> = [];
    let logins = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const headers = init.headers as Record<string, string>;
        calls.push({ url, auth: headers.Authorization, body: JSON.parse(String(init.body)) });
        if (url.endsWith('/api/login')) {
          logins++;
          return new Response(JSON.stringify({ token: `t${logins}`, expires_at: new Date(Date.now() + 3600_000).toISOString() }));
        }
        if (headers.Authorization === 'Bearer t1') return new Response('expired', { status: 401 });
        return new Response(
          JSON.stringify({ reply: '{"searchText":"臺北市兒童美術館","alternatives":[],"city":"臺北市"}' }),
        );
      }),
    );

    const r = await interpretQuery('天母那間兒童美術館');
    expect(r?.searchText).toBe('臺北市兒童美術館');
    expect(calls.map((c) => c.url)).toEqual([
      'https://gemma.test/api/login',
      'https://gemma.test/api/chat',
      'https://gemma.test/api/login',
      'https://gemma.test/api/chat',
    ]);
    expect(calls[1].body).toMatchObject({ stream: false, web_search: false });
    expect(calls[1].body?.format).toBeTypeOf('object');
    vi.unstubAllGlobals();
  });
});
