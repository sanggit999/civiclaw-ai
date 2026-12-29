import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DefaultContractPolicyProvider } from '../../../src/contract/policy-provider.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';
import { createGapRecorderFromQueue, createGapRecorderFromSupabase, createGatewayGapRecorder } from '../../../src/rag/pipeline.js';
import { SupabaseGapRepository } from '../../../src/storage/supabase-gap-repo.js';
import { IGapRecorder } from '../../../src/rag/types.js';

function listFiles(dir: string, ext: RegExp): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name.startsWith('.')) return [];
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, ext) : ext.test(e.name) ? [full] : [];
  });
}

// Nguồn sự thật: schema.sql, không phải chuỗi do code hay mock tự khai
const schemaTables = new Set(
  listFiles('specs', /\.sql$/).flatMap((f) =>
    [...fs.readFileSync(f, 'utf-8').matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?(?:public\.)?([a-z_]+)/gi)].map((m) => m[1])
  )
);

function makeHandler(gapRecorder?: IGapRecorder): CivicLawMcpHandler {
  return new CivicLawMcpHandler({
    searchEngine: new LegalSearchEngine([]),
    policyProvider: new DefaultContractPolicyProvider(),
    gapRecorder,
  });
}

// Chỉ giả lập biên mạng Supabase; repo và adapter là code thật
const rpcCalls: string[] = [];
const rpcDomains: unknown[] = [];

function supabaseClient(dbWorks: boolean, rpcRow?: Record<string, unknown>) {
  const row = { id: 7, query_text: 'q', normalized_query: 'q', domain_guess: 'OTHER', hit_count: 1, status: 'unreviewed' };
  const failed = { data: null, error: { message: 'db down' } };
  const query = {
    select: () => query,
    eq: () => query,
    insert: () => query,
    maybeSingle: async () => failed,
    single: async () => failed,
  };
  return {
    rpc: async (fn: string, args: { p_domain_guess: string }) => {
      rpcCalls.push(fn);
      rpcDomains.push(args.p_domain_guess);
      return dbWorks ? { data: rpcRow ?? row, error: null } : failed;
    },
    from: () => query,
  } as never;
}

function supabaseRecorder(dbWorks: boolean, rpcRow?: Record<string, unknown>): IGapRecorder {
  return createGapRecorderFromSupabase(new SupabaseGapRepository(supabaseClient(dbWorks, rpcRow)));
}

async function report(handler: CivicLawMcpHandler) {
  const res = await handler.callTool('report_legal_gap', { query: 'quy định nuôi thú cưng ở chung cư' });
  return { isError: res.isError, data: res.structuredContent as Record<string, unknown> };
}

describe('Spec 033: hợp đồng hàng đợi khoảng trống tri thức', () => {
  it('mọi bảng code gọi bằng .from() đều có trong schema.sql', () => {
    const used = ['src', 'admin/app', 'admin/lib'].flatMap((dir) =>
      listFiles(dir, /\.tsx?$/).flatMap((f) =>
        [...fs.readFileSync(f, 'utf-8').matchAll(/(?<!Array|Buffer)\.from\(\s*(?:'([a-z_]+)'|"([a-z_]+)")/g)]
          .map((m) => m[1] ?? m[2])
          .filter(Boolean)
      )
    );
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((t) => !schemaTables.has(t))).toEqual([]);
  });

  it('mô tả tool report_legal_gap chỉ nhắc bảng có thật', async () => {
    const res = await makeHandler().handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = (res?.result as { tools: { name: string; description: string }[] }).tools;
    const description = tools.find((t) => t.name === 'report_legal_gap')!.description;
    const mentioned = description.match(/\b[a-z]+_[a-z_]+\b/g) ?? [];
    expect(mentioned).toContain('unresolved_queries');
    expect(mentioned.filter((t) => !schemaTables.has(t))).toEqual([]);
  });

  it('Supabase: báo đúng bảng có thật và status của bản ghi', async () => {
    const { data } = await report(makeHandler(supabaseRecorder(true)));
    expect(data.storageTarget).toBe('unresolved_queries');
    expect(schemaTables.has('unresolved_queries')).toBe(true);
    expect(rpcCalls).toContain('record_unresolved_query');
    expect(data).toMatchObject({ recorded: true, status: 'unreviewed', gapId: '7' });
  });

  it('Không Supabase: báo lưu trong RAM', async () => {
    const engine = new LegalSearchEngine([]);
    for (const recorder of [createGapRecorderFromQueue(engine.getGapQueue()), undefined]) {
      const { data } = await report(makeHandler(recorder));
      expect(data).toMatchObject({ recorded: true, storageTarget: 'in_memory_gap_queue', status: 'unreviewed' });
    }
  });

  it('RPC trả bản ghi toàn null (câu hỏi không đủ chữ): không được báo đã lưu', async () => {
    const empty = { id: null, query_text: null, domain_guess: null, hit_count: null, status: null };
    const { isError, data } = await report(makeHandler(supabaseRecorder(true, empty)));
    expect(isError).toBe(true);
    expect(data.recorded).toBe(false);
  });

  it('Gateway: có Supabase thì chat và MCP ghi vào DB, không có thì ghi RAM', () => {
    const queue = new LegalSearchEngine([]).getGapQueue();
    expect(createGatewayGapRecorder(supabaseClient(true), queue).storageTarget).toBe('unresolved_queries');
    expect(createGatewayGapRecorder(undefined, queue).storageTarget).toBe('in_memory_gap_queue');
  });

  it('domain gửi xuống DB luôn là mã hợp lệ, thiếu thì đoán theo câu hỏi', async () => {
    const recorder = supabaseRecorder(true);
    const cases: [string | undefined, string][] = [
      [undefined, 'TRAFFIC'],
      ['ALL', 'TRAFFIC'],
      ['traffic', 'TRAFFIC'],
      ['LAND', 'LAND'],
    ];
    for (const [input, expected] of cases) {
      rpcDomains.length = 0;
      await recorder.recordQuery('mức phạt vượt đèn đỏ', input);
      expect(rpcDomains).toEqual([expected]);
    }
  });

  it('ghi thất bại phải để lại cảnh báo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await supabaseRecorder(false).recordQuery('mức phạt vượt đèn đỏ');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('DB ghi lỗi: không được báo đã lưu', async () => {
    const { isError, data } = await report(makeHandler(supabaseRecorder(false)));
    expect(isError).toBe(true);
    expect(data.recorded).toBe(false);
  });
});
