import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  fetchAdminStats,
  fetchUnresolvedQueries,
  fetchSystemConfigs,
  fetchChatSessions,
  fetchChatSessionMessages,
  fetchLegalDomains,
  fetchGatewayHealth,
  searchLaws,
  auditContractDirect,
} from '../../../admin/lib/api-client';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';

/** Lỗi gốc giả lập: không được xuất hiện trong phản hồi trả về trình duyệt */
/** Lần nạp đầu của thư viện giao diện rất chậm khi chạy song song cả bộ test */
const RENDER_TIMEOUT_MS = 120_000;

const RAW_DB_ERROR = 'relation "secret_table" does not exist';

type DbResult = { data?: unknown[] | null; count?: number | null; error: { message: string } | null };

/** Query builder giả: mọi phương thức trả chính nó, await thì ra kết quả của bảng */
function fakeSupabase(resultFor: (table: string) => DbResult) {
  return {
    from: (table: string) => {
      const builder: Record<string, unknown> = {
        then: (resolve: (r: DbResult) => unknown) => resolve(resultFor(table)),
      };
      for (const m of ['select', 'eq', 'order', 'limit']) builder[m] = () => builder;
      return builder;
    },
  };
}

async function callRoute(route: 'sessions' | 'stats', client: unknown, query = '') {
  vi.doMock('@/lib/supabase-server', () => ({ getSupabaseServerClient: () => client }));
  const { GET } = await import(`../../../admin/app/api/${route}/route.ts`);
  return GET(new Request(`http://localhost:3000/api/${route}${query}`)) as Promise<Response>;
}

const empty: DbResult = { data: [], count: 0, error: null };
const broken: DbResult = { data: null, count: null, error: { message: RAW_DB_ERROR } };

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Spec 048 - route admin', () => {
  it.each(['', '?id=s1'])('sessions%s: bảng rỗng trả mảng rỗng', async (query) => {
    const res = await callRoute('sessions', fakeSupabase(() => empty), query);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it.each([
    ['sessions', ''],
    ['sessions', '?id=s1'],
    ['stats', ''],
  ] as const)('%s%s: Supabase lỗi hoặc chưa cấu hình trả 503, không lộ lỗi gốc', async (route, query) => {
    for (const client of [fakeSupabase(() => broken), null]) {
      vi.resetModules();
      const res = await callRoute(route, client, query);
      expect(res.status).toBe(503);
      expect(await res.text()).not.toContain('secret_table');
    }
  });

  it('stats: chỉ một phép đếm hỏng cũng báo lỗi, không thay bằng số mặc định', async () => {
    const client = fakeSupabase((t) => (t === 'system_configs' ? broken : empty));
    expect((await callRoute('stats', client)).status).toBe(503);
  });

  it('stats: DB rỗng trả số 0 thật', async () => {
    const res = await callRoute('stats', fakeSupabase(() => empty));
    expect(await res.json()).toMatchObject({ legalChunksCount: 0, chatMessagesCount: 0 });
  });
});

describe('Spec 048 - api-client', () => {
  const offline = () => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

  it('không đọc được thì ném lỗi, không trả dữ liệu thay thế', async () => {
    offline();
    for (const call of [
      fetchAdminStats,
      fetchUnresolvedQueries,
      fetchSystemConfigs,
      fetchChatSessions,
      () => fetchChatSessionMessages('s1'),
    ]) {
      await expect(call()).rejects.toThrow();
    }
  });

  it('hàng đợi và cấu hình rỗng trả mảng rỗng', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('[]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })));
    expect(await fetchUnresolvedQueries()).toEqual([]);
    expect(await fetchSystemConfigs()).toEqual([]);
  });

  it('mất gateway: tra cứu, lĩnh vực, kiểm toán chỉ có lỗi', async () => {
    offline();
    const search = await searchLaws('nồng độ cồn');
    expect(search.results).toEqual([]);
    expect(search.errorMessage).toBeTruthy();

    const domains = await fetchLegalDomains();
    expect(domains).toMatchObject({ totalChunks: 0, domains: [] });
    expect(domains.errorMessage).toBeTruthy();

    const report = await auditContractDirect('Hợp đồng thuê nhà', 'RENTAL');
    expect(report.findings).toEqual([]);
    expect(report.riskScore).toBe(0);
    expect(report.errorMessage).toBeTruthy();
  });

  it('mất gateway: health không bịa số đoạn luật', async () => {
    offline();
    expect((await fetchGatewayHealth()).database.chunkCount).toBeUndefined();
  });
});

describe('Spec 048 - agent và vitest', () => {
  it('không có RAG pipeline: hỏi vượt đèn đỏ không có căn cứ, không có số tiền', async () => {
    const res = await new CivicLawAgent().process({ query: 'Vượt đèn đỏ xe máy phạt bao nhiêu?' });
    expect(res.isGrounded).toBe(false);
    expect(res.citations).toEqual([]);
    expect(res.answer).not.toMatch(/\d{1,3}(\.\d{3})+|triệu/);
  });

  it('bộ lọc không khớp file test nào thì vitest thoát mã lỗi', () => {
    const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'khong-co-file-test-nao'], {
      encoding: 'utf-8',
    });
    expect(run.status).not.toBe(0);
    // Phải thoát vì không có test, không phải vì không chạy được vitest
    expect(run.stdout + run.stderr).toContain('No test files found');
  }, RENDER_TIMEOUT_MS);
});

describe('Spec 048 - sau review', () => {
  /** Dựng trang ở trạng thái đầu tiên (chưa tải xong gì) bằng đúng React của admin */
  async function firstRender(page: 'configs' | 'gaps' | 'sessions'): Promise<string> {
    const require = createRequire(path.resolve('admin/package.json'));
    const { createElement } = require('react');
    const { renderToStaticMarkup } = require('react-dom/server');
    const mod = await import(`../../../admin/app/${page}/page.tsx`);
    // Chỉ so phần chữ người dùng thấy, bỏ thẻ và style (vd "width:100%")
    return renderToStaticMarkup(createElement(mod.default)).replace(/<[^>]+>/g, ' ');
  }

  it('configs: chưa đọc xong DB thì không có nút Lưu', async () => {
    expect(await firstRender('configs')).not.toContain('Lưu thay đổi cấu hình');
  }, RENDER_TIMEOUT_MS);

  it.each(['gaps', 'sessions'] as const)('%s: đang tải thì không hiện số 0 hay số viết cứng', async (page) => {
    const html = await firstRender(page);
    expect(html).not.toMatch(/0 phiên|0 câu hỏi|Sạch sẽ|HOÀN HẢO|\+12%|~4 tin|100%\s+Grounded/);
  }, RENDER_TIMEOUT_MS);

  it('stats: chưa có tin nhắn thì không báo 100% có căn cứ', async () => {
    const res = await callRoute('stats', fakeSupabase(() => empty));
    expect((await res.json()).groundedRatioPercent).toBeNull();
  });

  it('mất gateway: health không bịa tên model', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect((await fetchGatewayHealth()).llm).toEqual({ configured: false, model: '' });
  });
});
