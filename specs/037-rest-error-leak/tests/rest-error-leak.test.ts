import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { HttpRouter } from '../../../src/api/router.js';
import { ChatController } from '../../../src/api/controllers/chat-controller.js';
import { SearchController } from '../../../src/api/controllers/search-controller.js';
import { ContractController } from '../../../src/api/controllers/contract-controller.js';
import { HealthController } from '../../../src/api/controllers/health-controller.js';
import { DuplicateContentError } from '../../../src/contract/version-types.js';

const SECRET = 'connect ECONNREFUSED db.internal:5432 password=hunter2';

// Giả lập phụ thuộc ở biên: mọi phương thức đều ném lỗi cho trước
const failing = (error: Error = new Error(SECRET)): any =>
  new Proxy({}, { get: () => () => { throw error; } });

let server: Server | undefined;

// Dựng HTTP server thật với router và controller thật
async function start(register: (router: HttpRouter) => void): Promise<string> {
  const router = new HttpRouter();
  register(router);
  server = createServer((req, res) => void router.handle(req, res));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function registerAll(router: HttpRouter, error?: Error): void {
  const chat = new ChatController(failing(error));
  const search = new SearchController(failing(error));
  const contract = new ContractController(failing(error), failing(error));
  router.register('POST', '/api/v1/chat', (q, s) => chat.handleChat(q, s));
  router.register('POST', '/api/v1/chat/stream', (q, s) => chat.handleChatStream(q, s));
  router.register('POST', '/api/v1/search', (q, s) => search.handleSearch(q, s));
  router.register('GET', '/api/v1/domains', (q, s) => search.handleListDomains(q, s));
  router.register('POST', '/api/v1/search/reload-config', (q, s) => search.handleReloadConfig(q, s));
  router.register('POST', '/api/v1/contracts/audit', (q, s) => contract.handleAudit(q, s));
  router.register('GET', '/api/v1/contracts/versions', (q, s) => contract.handleListVersions(q, s));
  router.register('GET', '/api/v1/contracts/compare', (q, s) => contract.handleCompareVersions(q, s));
  router.register('GET', '/boom', () => { throw new Error(SECRET); });
}

const post = (body: string): RequestInit => ({ method: 'POST', body });

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

describe('Spec 037: REST không lộ lỗi nội bộ', () => {
  it.each([
    ['/api/v1/chat', post('{"query":"a"}'), 'RAG_PIPELINE_ERROR'],
    ['/api/v1/search', post('{"query":"abc","mode":"admin"}'), 'SEARCH_ENGINE_ERROR'],
    ['/api/v1/domains', undefined, 'DOMAINS_FETCH_ERROR'],
    ['/api/v1/search/reload-config', post(''), 'CONFIG_RELOAD_ERROR'],
    ['/api/v1/contracts/audit', post('{"content":"a"}'), 'CONTRACT_AUDIT_ERROR'],
    ['/api/v1/contracts/versions?documentId=d', undefined, 'LIST_VERSIONS_ERROR'],
    ['/api/v1/contracts/compare?documentId=d', undefined, 'COMPARE_VERSIONS_ERROR'],
    ['/boom', undefined, 'INTERNAL_SERVER_ERROR'],
  ])('%s: thông báo chung, có requestId, log giữ lỗi gốc', async (path, init, code) => {
    vi.stubEnv('GATEWAY_ADMIN_SECRET', '');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const base = await start((router) => registerAll(router));

    const res = await fetch(base + path, init);
    const text = await res.text();
    const requestId = res.headers.get('x-request-id');

    expect(res.status).toBe(500);
    expect(text).not.toContain('ECONNREFUSED');
    expect(JSON.parse(text).error).toMatchObject({ code, details: { requestId } });
    const logged = log.mock.calls.find((call) => String(call[0]).includes(requestId!));
    expect((logged?.[1] as Error).message).toBe(SECRET);
  });

  it.each([
    ['degraded', async () => ({ error: { message: SECRET } })],
    ['unreachable', async () => { throw new Error(SECRET); }],
  ])('health %s: không lộ thông báo Supabase', async (status, query) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const supabase: any = { from: () => ({ select: () => ({ limit: () => ({ retry: () => ({ abortSignal: query }) }) }) }) };
    const health = new HealthController(supabase);
    const base = await start((router) =>
      router.register('GET', '/api/v1/health', (q, s) => health.handleHealth(q, s))
    );

    const text = await (await fetch(`${base}/api/v1/health`)).text();

    expect(text).not.toContain('ECONNREFUSED');
    expect(JSON.parse(text).database.status).toBe(status);
    expect(JSON.parse(text).dependencies.database).toBe(status);
    expect(log).toHaveBeenCalled();
  });

  it.each(['/api/v1/chat', '/api/v1/chat/stream', '/api/v1/search', '/api/v1/contracts/audit'])(
    '%s: JSON sai trả 400',
    async (path) => {
      const base = await start((router) => registerAll(router));

      const res = await fetch(base + path, post('{bad'));

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe('BAD_REQUEST');
    }
  );

  it.each([
    [404, new Error('Hồ sơ hợp đồng "d" không tồn tại.')],
    [409, new DuplicateContentError('d', 'hash')],
  ])('lỗi nghiệp vụ %i giữ nguyên thông báo', async (status, error) => {
    const base = await start((router) => registerAll(router, error));

    const res = await fetch(`${base}/api/v1/contracts/audit`, post('{"content":"a"}'));

    expect(res.status).toBe(status);
    expect((await res.json()).error.message).toBe(error.message);
  });
});
