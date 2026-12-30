import { describe, it, expect, vi, afterEach } from 'vitest';
// Spec 040: không còn khoá/mật khẩu mặc định, test tự đặt trước khi nạp module
vi.hoisted(() => {
  process.env.ADMIN_SESSION_SECRET ||= 'test-session-secret';
  process.env.ADMIN_DEFAULT_EMAIL ||= 'admin@example.test';
  process.env.ADMIN_DEFAULT_PASSWORD ||= 'Test-Only-Password-1';
});
import { IncomingMessage, ServerResponse } from 'node:http';
import { HttpRouter } from '../../../src/api/router.js';
import {
  GatewaySecurityGuard,
  timingSafeTokenEqual,
} from '../../../src/api/security-middleware.js';
import {
  GET as gatewayProxyGet,
  POST as gatewayProxyPost,
} from '../../../admin/app/api/gateway/[...path]/route';
import { createSessionToken } from '../../../admin/lib/auth-service';
import { DEFAULT_AUTH_CONFIG } from '../../../admin/lib/auth-types';

function invokeRouter(
  router: HttpRouter,
  reqOptions: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    remoteAddress?: string;
  }
): Promise<{ statusCode: number; headers: Record<string, string>; body: any }> {
  return new Promise((resolve) => {
    let statusCode = 0;
    const headers: Record<string, string> = {};
    let raw = '';

    const req = {
      method: reqOptions.method || 'GET',
      url: reqOptions.url || '/api/v1/health',
      headers: reqOptions.headers || {},
      socket: { remoteAddress: reqOptions.remoteAddress || '127.0.0.1' },
    } as unknown as IncomingMessage;

    const res = {
      headersSent: false,
      writeHead(code: number, h?: Record<string, string>) {
        statusCode = code;
        if (h) {
          for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v;
        }
        return res;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      end(chunk?: string) {
        raw = chunk || '';
        resolve({
          statusCode,
          headers,
          body: raw ? JSON.parse(raw) : null,
        });
      },
    } as unknown as ServerResponse;

    void router.handle(req, res);
  });
}

describe('Spec 026: Production Security (Auth, Rate Limit, CORS Whitelist & Admin Proxy)', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.GATEWAY_API_KEY;
    delete process.env.GATEWAY_ADMIN_SECRET;
    vi.restoreAllMocks();
  });

  it('t1: CORS Whitelist nghiêm ngặt + Security Headers chuẩn OWASP', async () => {
    const router = new HttpRouter({
      security: {
        corsOrigins: ['https://admin.civiclaw.vn'],
      },
    });
    router.register('GET', '/api/v1/health', (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });

    const allowed = await invokeRouter(router, {
      url: '/api/v1/health',
      headers: { origin: 'https://admin.civiclaw.vn' },
    });
    expect(allowed.headers['access-control-allow-origin']).toBe('https://admin.civiclaw.vn');
    expect(allowed.headers['vary']).toBe('Origin');
    expect(allowed.headers['x-content-type-options']).toBe('nosniff');
    expect(allowed.headers['x-frame-options']).toBe('DENY');

    const blockedOrigin = await invokeRouter(router, {
      url: '/api/v1/health',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(blockedOrigin.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('t2a: Gateway API Key Auth cho phép /health, /domains công khai và chặn 401 khi thiếu key ở /chat', async () => {
    const router = new HttpRouter({
      security: {
        apiKey: 'secret-prod-key-123',
        adminSecret: 'admin-secret-456',
      },
    });
    router.register('GET', '/api/v1/health', (_req, res) => {
      res.writeHead(200);
      res.end(JSON.stringify({ status: 'ok' }));
    });
    router.register('POST', '/api/v1/chat', (_req, res) => {
      res.writeHead(200);
      res.end(JSON.stringify({ success: true }));
    });

    const healthOk = await invokeRouter(router, { method: 'GET', url: '/api/v1/health' });
    expect(healthOk.statusCode).toBe(200);

    const chatNoKey = await invokeRouter(router, { method: 'POST', url: '/api/v1/chat' });
    expect(chatNoKey.statusCode).toBe(401);
    expect(chatNoKey.body.error.code).toBe('UNAUTHORIZED');

    const chatWithApiKey = await invokeRouter(router, {
      method: 'POST',
      url: '/api/v1/chat',
      headers: { 'x-api-key': 'secret-prod-key-123' },
    });
    expect(chatWithApiKey.statusCode).toBe(200);

    const chatWithBearer = await invokeRouter(router, {
      method: 'POST',
      url: '/api/v1/chat',
      headers: { authorization: 'Bearer secret-prod-key-123' },
    });
    expect(chatWithBearer.statusCode).toBe(200);
    expect(timingSafeTokenEqual('abc', 'abc')).toBe(true);
    expect(timingSafeTokenEqual('abc', 'abd')).toBe(false);
  });

  it('t2b: Rate Limiter 2 tầng chặn 429 RATE_LIMITED kèm Retry-After khi spam route tốn tài nguyên', async () => {
    let now = 10000;
    const router = new HttpRouter({
      security: {
        enableRateLimit: true,
        rateLimitWindowMs: 60000,
        rateLimitMaxRequests: 10,
        expensiveRouteMaxRequests: 2,
        nowFn: () => now,
      },
    });
    router.register('POST', '/api/v1/chat', (_req, res) => {
      res.writeHead(200);
      res.end(JSON.stringify({ ok: true }));
    });

    const r1 = await invokeRouter(router, { method: 'POST', url: '/api/v1/chat', remoteAddress: '10.0.0.5' });
    const r2 = await invokeRouter(router, { method: 'POST', url: '/api/v1/chat', remoteAddress: '10.0.0.5' });
    const r3 = await invokeRouter(router, { method: 'POST', url: '/api/v1/chat', remoteAddress: '10.0.0.5' });

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMITED');
    expect(Number(r3.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // Qua cửa sổ mới -> reset bucket sạch sẽ
    now += 61000;
    const r4 = await invokeRouter(router, { method: 'POST', url: '/api/v1/chat', remoteAddress: '10.0.0.5' });
    expect(r4.statusCode).toBe(200);

    const envGuard = GatewaySecurityGuard.fromEnv({
      GATEWAY_API_KEY: 'k1',
      GATEWAY_CORS_ORIGINS: 'https://a.vn, https://b.vn',
      GATEWAY_RATE_LIMIT_MAX: '80',
    });
    expect(envGuard.getSecurityConfigSummary()).toEqual({
      authEnabled: true,
      rateLimitEnabled: true,
      corsOrigins: ['https://a.vn', 'https://b.vn'],
      rateLimitMaxRequests: 80,
      expensiveRouteMaxRequests: 30,
    });
  });

  it('t3: Admin Server-Side Proxy chặn request thiếu cookie (401) và tự gắn x-api-key ở server khi có session hợp lệ', async () => {
    process.env.GATEWAY_API_KEY = 'server-only-key';
    const unauthReq = {
      method: 'GET',
      headers: new Headers(),
      nextUrl: new URL('http://localhost:3000/api/gateway/health'),
      cookies: { get: () => undefined },
    } as any;

    const unauthRes = await gatewayProxyGet(unauthReq, {
      params: Promise.resolve({ path: ['health'] }),
    });
    expect(unauthRes.status).toBe(401);

    const validToken = createSessionToken({
      id: 'admin-1',
      email: 'admin@civiclaw.vn',
      role: 'SUPER_ADMIN',
      fullName: 'Admin',
    });

    const fetchSpy = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      expect(h.get('x-api-key')).toBe('server-only-key');
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const authReq = {
      method: 'GET',
      headers: new Headers(),
      nextUrl: new URL('http://localhost:3000/api/gateway/health'),
      cookies: {
        get: (name: string) =>
          name === DEFAULT_AUTH_CONFIG.sessionCookieName ? { value: validToken } : undefined,
      },
    } as any;

    const okRes = await gatewayProxyGet(authReq, {
      params: Promise.resolve({ path: ['health'] }),
    });
    expect(okRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('t4: Admin Proxy từ chối cookie giả (401), chặn path traversal (400) và stream SSE POST /chat/stream', async () => {
    process.env.GATEWAY_API_KEY = 'server-only-key';
    process.env.GATEWAY_ADMIN_SECRET = 'server-admin-secret';

    const forgedReq = {
      method: 'GET',
      headers: new Headers(),
      nextUrl: new URL('http://localhost:3000/api/gateway/health'),
      cookies: {
        get: (name: string) =>
          name === DEFAULT_AUTH_CONFIG.sessionCookieName ? { value: 'forged.invalid.token' } : undefined,
      },
    } as any;
    const forgedRes = await gatewayProxyGet(forgedReq, {
      params: Promise.resolve({ path: ['health'] }),
    });
    expect(forgedRes.status).toBe(401);

    const validToken = createSessionToken({
      id: 'admin-1',
      email: 'admin@civiclaw.vn',
      role: 'SUPER_ADMIN',
      fullName: 'Admin',
    });
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    for (const badPath of [['..', 'secret'], ['%2e%2e', 'admin'], ['chat?evil=1'], []]) {
      const badReq = {
        method: 'GET',
        headers: new Headers(),
        nextUrl: new URL('http://localhost:3000/api/gateway/bad'),
        cookies: {
          get: (name: string) =>
            name === DEFAULT_AUTH_CONFIG.sessionCookieName ? { value: validToken } : undefined,
        },
      } as any;
      const badRes = await gatewayProxyGet(badReq, {
        params: Promise.resolve({ path: badPath }),
      });
      expect(badRes.status).toBe(400);
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    const sseFetchSpy = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      expect(h.get('x-api-key')).toBe('server-only-key');
      expect(h.get('x-admin-token')).toBe('server-admin-secret');
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"token":"Luật Đất đai"}\n\n'));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          'x-accel-buffering': 'no',
        },
      });
    });
    global.fetch = sseFetchSpy as unknown as typeof fetch;

    const streamReq = {
      method: 'POST',
      headers: new Headers({ 'content-type': 'application/json' }),
      nextUrl: new URL('http://localhost:3000/api/gateway/chat/stream'),
      text: async () => JSON.stringify({ query: 'Luật Đất đai 2024' }),
      cookies: {
        get: (name: string) =>
          name === DEFAULT_AUTH_CONFIG.sessionCookieName ? { value: validToken } : undefined,
      },
    } as any;

    const streamRes = await gatewayProxyPost(streamReq, {
      params: Promise.resolve({ path: ['chat', 'stream'] }),
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toBe('text/event-stream');
    expect(streamRes.headers.get('x-accel-buffering')).toBe('no');
    const bodyText = await streamRes.text();
    expect(bodyText).toContain('data: {"token":"Luật Đất đai"}');
  });
});
