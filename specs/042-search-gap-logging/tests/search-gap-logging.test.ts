import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';

// Tên hàm và tham số theo specs/003-supabase-storage/schema.sql
const RPC = 'record_unresolved_query';
const QUERY = 'thủ tục đăng ký nhãn hiệu độc quyền';

let server: ApiGatewayServer | undefined;

afterEach(async () => {
  await server?.stop();
  server = undefined;
  vi.restoreAllMocks();
});

/** Supabase giả ở biên ngoài: ghi được, ghi lỗi, hoặc mất mạng */
function fakeSupabase(mode: 'ok' | 'error' | 'throw' = 'ok') {
  const rpc = vi.fn(async (_name: string, args: { p_query_text: string }) => {
    if (mode === 'throw') throw new Error(`mất mạng khi ghi ${args.p_query_text}`);
    return mode === 'ok'
      ? { data: { id: 1, query_text: args.p_query_text, hit_count: 1 }, error: null }
      : { data: null, error: { message: 'db down' } };
  });
  const failed = { data: null, error: { message: 'db down' } };
  const chain: Record<string, unknown> = {
    maybeSingle: async () => failed,
    single: async () => failed,
  };
  for (const name of ['select', 'eq', 'insert', 'update']) chain[name] = () => chain;
  return { rpc, from: () => chain };
}

interface Options {
  supabase?: ReturnType<typeof fakeSupabase>;
  /** undefined: không có bộ tra cứu lai, đi đường từ khoá */
  hybridScore?: number;
}

async function search(body: Record<string, unknown>, options: Options = {}, appKey?: string) {
  const supabase = options.supabase ?? fakeSupabase();
  const score = options.hybridScore;
  server = createApiGateway({
    config: { port: 0, host: '127.0.0.1', ...(appKey ? { security: { apiKey: 'full-key', appKey } } : {}) },
    supabaseClient: supabase as any,
    searchEngine: new LegalSearchEngine([]),
    hybridRetriever:
      score === undefined
        ? undefined
        : ({
            search: async () => ({
              topScore: score,
              results: score > 0 ? [{ score, chunk: {} }] : [],
              retrievalMode: 'lexical',
              queryTooShort: false,
            }),
          } as any),
  });
  await server.start();
  const res = await fetch(`http://127.0.0.1:${server.getPort()}/api/v1/search`, {
    method: 'POST',
    headers: appKey ? { 'x-api-key': appKey } : {},
    body: JSON.stringify(body),
  });
  return { status: res.status, data: ((await res.json()) as any).data, rpc: supabase.rpc };
}

describe('Spec 042: câu tra cứu không có kết quả vào unresolved_queries', () => {
  it.each([
    ['đường tra cứu lai', 0],
    ['đường từ khoá', undefined],
  ])('%s: ghi một lần và báo đã ghi', async (_name, hybridScore) => {
    const { data, rpc } = await search({ query: QUERY }, { hybridScore });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(RPC, { p_query_text: QUERY, p_domain_guess: 'OTHER' });
    expect(data.isFound).toBe(false);
    expect(data.loggedToKnowledgeGap).toBe(true);
  });

  it('có chọn lĩnh vực vẫn ghi, kèm mã lĩnh vực', async () => {
    const { rpc } = await search({ query: QUERY, domain: 'LABOR' }, { hybridScore: 0 });

    expect(rpc).toHaveBeenCalledWith(RPC, { p_query_text: QUERY, p_domain_guess: 'LABOR' });
  });

  it('khoá app gửi mode admin vẫn bị ghi như người dân', async () => {
    const { data, rpc } = await search({ query: QUERY, mode: 'admin' }, {}, 'app-key');

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(data.loggedToKnowledgeGap).toBe(true);
  });

  it('có kết quả thì không ghi', async () => {
    const { data, rpc } = await search({ query: QUERY }, { hybridScore: 1 });

    expect(data.isFound).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(['error', 'throw'] as const)('ghi thất bại (%s): vẫn 200, không báo đã ghi', async (mode) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { status, data } = await search({ query: QUERY }, { supabase: fakeSupabase(mode), hybridScore: 0 });

    expect(status).toBe(200);
    expect(data.loggedToKnowledgeGap).toBe(false);
    expect(data.message).not.toContain('ghi nhận');
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(QUERY);
  });

  it('ghi được thì thông báo mới nói đã ghi nhận', async () => {
    const { data } = await search({ query: QUERY }, { hybridScore: 0 });

    expect(data.message).toContain('ghi nhận');
  });

  it.each([
    ['chế độ admin', { query: QUERY, mode: 'admin' }],
    ['câu quá ngắn', { query: 'a' }],
    ['lọc trong một văn bản', { query: QUERY, docNumber: '168/2024/NĐ-CP' }],
    ['dán đoạn hợp đồng', { query: 'Rà soát điều khoản giúp em: người lao động thử việc 6 tháng không đóng BHXH' }],
  ])('không ghi: %s', async (_name, body) => {
    // Cả đường từ khoá lẫn đường tra cứu lai
    for (const hybridScore of [undefined, 0]) {
      const { data, rpc } = await search(body, { hybridScore });

      expect(rpc).not.toHaveBeenCalled();
      expect(data.loggedToKnowledgeGap).toBe(false);
      expect(data.message).not.toContain('ghi nhận');
      await server?.stop();
      server = undefined;
    }
  });
});
