import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { GatewaySecurityGuard } from '../../../src/api/security-middleware.js';

const KEYS = { apiKey: 'full-key', adminSecret: 'admin-key', appKey: 'app-key' };

const APP_ROUTES = [
  ['POST', '/api/v1/chat/stream'],
  ['POST', '/api/v1/search'],
  ['GET', '/api/v1/domains'],
  ['GET', '/api/v1/health'],
];
const BLOCKED_ROUTES = [
  ['POST', '/api/v1/chat'],
  ['POST', '/api/v1/search/reload-config'],
  ['POST', '/api/v1/contracts/audit'],
  ['GET', '/api/v1/contracts/versions'],
  ['POST', '/mcp'],
];

let server: ApiGatewayServer | undefined;

// Gateway thật; chỉ giả lập pipeline, kho tìm kiếm, hợp đồng và MCP
async function start(security: Record<string, string> = KEYS) {
  const chat = vi.fn(async () => ({ answer: 'a', citations: [], isGrounded: false, verifiedSources: [] }));
  const search = vi.fn(() => ({ isFound: false, results: [] }));
  const restricted = vi.fn(async () => ({}));
  server = createApiGateway({
    config: { port: 0, host: '127.0.0.1', security },
    ragPipeline: { chat } as any,
    searchEngine: {
      search,
      updateConfig: () => {},
      getConfig: () => ({}),
      getStopWordsCount: () => 0,
      getDomainSummary: () => [],
    } as any,
    lifecycleManager: { auditContract: restricted } as any,
    mcpHandler: { handleRequest: restricted } as any,
  });
  await server.start();
  const base = `http://127.0.0.1:${server.getPort()}`;
  const call = (method: string, path: string, key?: string, header = 'x-api-key') =>
    fetch(base + path, {
      method,
      headers: key ? { [header]: key } : {},
      body: method === 'POST' ? JSON.stringify({ query: 'vượt đèn đỏ' }) : undefined,
    });
  return { call, restricted };
}

afterEach(async () => {
  await server?.stop();
  server = undefined;
});

describe('Spec 035: khoá app quyền hẹp', () => {
  it.each(APP_ROUTES)('cho khoá app gọi %s %s', async (method, path) => {
    const { call } = await start();

    const res = await call(method, path, KEYS.appKey);
    await res.text();

    expect(res.status).toBe(200);
  });

  it.each(BLOCKED_ROUTES)('từ chối khoá app ở %s %s', async (method, path) => {
    const { call, restricted } = await start();

    const res = await call(method, path, KEYS.appKey);

    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('FORBIDDEN');
    expect(restricted).not.toHaveBeenCalled();
  });

  it.each([
    ['x-admin-token', KEYS.appKey],
    ['authorization', `Bearer ${KEYS.appKey}`],
  ])('khoá app gửi qua %s cũng chỉ có quyền hẹp', async (header, value) => {
    const { call } = await start();

    const res = await call('POST', '/api/v1/chat', value, header);

    expect(res.status).toBe(403);
    await res.text();
  });

  it('khoá gateway và admin vẫn toàn quyền', async () => {
    const { call } = await start();

    for (const key of [KEYS.apiKey, KEYS.adminSecret]) {
      const res = await call('POST', '/api/v1/chat', key);
      expect(res.status).toBe(200);
      await res.text();
    }
  });

  it('chỉ đặt khoá app thì request không khoá bị 401', async () => {
    const { call } = await start({ appKey: KEYS.appKey });

    const res = await call('POST', '/api/v1/search');

    expect(res.status).toBe(401);
    await res.text();
  });

  it('không đặt khoá nào thì vẫn chạy như dev local', async () => {
    const { call } = await start({});

    const res = await call('POST', '/api/v1/search');

    expect(res.status).toBe(200);
    await res.text();
  });

  it.each(['apiKey', 'adminSecret'])('ném lỗi khi khoá app trùng %s', (field) => {
    expect(() => new GatewaySecurityGuard({ [field]: 'same', appKey: 'same' })).toThrow(/GATEWAY_APP_KEY/);
  });
});
