import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';

const KEYS = { apiKey: 'full-key', adminSecret: 'admin-key', appKey: 'app-key' };

let server: ApiGatewayServer | undefined;

afterEach(async () => {
  await server?.stop();
  server = undefined;
  vi.unstubAllEnvs();
});

async function search(headers: Record<string, string>, body: object, adminSecret = KEYS.adminSecret) {
  vi.stubEnv('GATEWAY_ADMIN_SECRET', adminSecret);
  const engine = new LegalSearchEngine([]);
  const spy = vi.spyOn(engine, 'search');
  server = createApiGateway({
    config: { port: 0, host: '127.0.0.1', security: { ...KEYS, adminSecret } },
    searchEngine: engine,
  });
  await server.start();
  const res = await fetch(`http://127.0.0.1:${server.getPort()}/api/v1/search`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any, spy };
}

const full = { 'x-api-key': KEYS.apiKey };
const browse = { query: '', mode: 'admin' };

describe('Spec 044: chế độ quản trị cần x-admin-token', () => {
  it.each([
    ['thiếu token', full],
    ['token sai', { ...full, 'x-admin-token': 'sai' }],
  ])('%s: 403 và không tra cứu', async (_name, headers) => {
    const { status, json, spy } = await search(headers, browse);

    expect(status).toBe(403);
    expect(json.error.code).toBe('FORBIDDEN');
    expect(spy).not.toHaveBeenCalled();
  });

  it('đúng token thì dùng chế độ quản trị', async () => {
    const { status, spy } = await search({ ...full, 'x-admin-token': KEYS.adminSecret }, browse);

    expect(status).toBe(200);
    expect(spy.mock.calls[0]).toMatchObject([{ mode: 'admin' }]);
  });

  it('khoá app gửi mode admin vẫn là citizen, không bị 403', async () => {
    const { status, spy } = await search({ 'x-api-key': KEYS.appKey }, { query: 'đèn đỏ', mode: 'admin' });

    expect(status).toBe(200);
    expect(spy.mock.calls[0]).toMatchObject([{ mode: 'citizen' }]);
  });

  it('không gửi mode thì như trước', async () => {
    const { status } = await search(full, { query: 'đèn đỏ' });

    expect(status).toBe(200);
  });

  it('chưa đặt admin secret thì giữ hành vi cũ', async () => {
    const { status } = await search(full, browse, '');

    expect(status).toBe(200);
  });
});

describe('Spec 044: MCP áp ngưỡng tin cậy', () => {
  const chunk = { id: 'c1', docNumber: 'x', domain: 'TRAFFIC', fullReference: 'Điều 1', content: 'nội dung' };

  async function mcpSearch(topScore: number) {
    const engine = new LegalSearchEngine([]);
    const mcp = new CivicLawMcpHandler({
      searchEngine: engine,
      hybridRetriever: {
        search: async () => ({ topScore, results: [{ chunk, score: topScore }], retrievalMode: 'lexical_fallback' }),
      },
    } as any);
    const result = await mcp.callTool('search_legal_db', { query: 'vượt đèn đỏ' });
    return { payload: JSON.parse(result.content[0].text), threshold: engine.getConfig().defaultConfidenceThreshold };
  }

  it('dưới ngưỡng: không trả đoạn luật', async () => {
    const { payload, threshold } = await mcpSearch(0.43);

    expect(threshold).toBeGreaterThan(0.43);
    expect(payload.isFound).toBe(false);
    expect(payload.chunks).toEqual([]);
    expect(payload.message).toContain('chưa tìm thấy căn cứ');
  });

  it('đạt ngưỡng: như trước', async () => {
    const { payload } = await mcpSearch(1);

    expect(payload.isFound).toBe(true);
    expect(payload.chunks).toHaveLength(1);
  });
});
