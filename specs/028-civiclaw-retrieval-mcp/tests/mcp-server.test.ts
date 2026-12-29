import fs from 'node:fs';
import path from 'node:path';
import { IncomingMessage, ServerResponse } from 'node:http';
import { describe, it, expect, vi } from 'vitest';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DefaultContractPolicyProvider } from '../../../src/contract/policy-provider.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';
import { createApiGateway } from '../../../src/api/gateway-factory.js';

function loadLandSampleChunks(): LegalChunk[] {
  const landPath = path.resolve('data/processed/31_2024_QH15.chunks.json');
  const all: LegalChunk[] = JSON.parse(fs.readFileSync(landPath, 'utf-8'));
  return all.slice(0, 350);
}

describe('Spec 028: CivicLaw Retrieval MCP Server (0 LLM cho Hermes Agent)', () => {
  it('t1: MCP initialize, tools/list (5 tools), search_legal_db, domain overview, audit rules, verify & HITL report_legal_gap', async () => {
    const chunks = loadLandSampleChunks();
    const searchEngine = new LegalSearchEngine(chunks);
    const policyProvider = new DefaultContractPolicyProvider();
    const recordQuery = vi.fn(async (q: string, d: string) => ({
      id: 'gap-123',
      queryText: q,
      normalizedText: q.toLowerCase(),
      domainGuess: d as any,
      status: 'unreviewed' as const,
      hitCount: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));

    const sessionStore = new InMemorySessionStore();
    const handler = new CivicLawMcpHandler({
      searchEngine,
      policyProvider,
      gapRecorder: { storageTarget: 'unresolved_queries', recordQuery },
      sessionStore,
    });

    // 1. Handshake & tools/list
    const initRes = await handler.handleJsonRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    expect((initRes?.result as any)?.serverInfo?.name).toBe('civiclaw-retrieval-mcp');

    const listRes = await handler.handleJsonRpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const tools = (listRes?.result as any)?.tools || [];
    expect(tools.length).toBeGreaterThanOrEqual(5);
    expect(tools.map((t: any) => t.name)).toEqual(
      expect.arrayContaining([
        'search_legal_db',
        'get_domain_overview',
        'get_contract_audit_rules',
        'verify_legal_citations',
        'report_legal_gap',
      ])
    );

    // 2. search_legal_db tìm được điều luật thật (0 Gemini LLM) & chặn Out-of-Scope
    const landSearch = await handler.callTool('search_legal_db', {
      query: 'nguyên tắc sử dụng đất',
      domain: 'LAND',
      limit: 3,
    });
    expect(landSearch.isError).toBeUndefined();
    const landData = landSearch.structuredContent as any;
    expect(landData.isFound).toBe(true);
    expect(landData.outOfScope).toBe(false);
    expect(landData.chunks.length).toBeGreaterThan(0);
    expect(landData.chunks[0].docNumber).toBe('31/2024/QH15');

    const oosSearch = await handler.callTool('search_legal_db', {
      query: 'tội phạm hình sự và mức án tù chung thân',
    });
    expect((oosSearch.structuredContent as any).outOfScope).toBe(true);
    expect((oosSearch.structuredContent as any).isFound).toBe(false);

    // 3. get_domain_overview & get_contract_audit_rules
    const overview = await handler.callTool('get_domain_overview', {});
    expect((overview.structuredContent as any).totalDomains).toBe(6);
    expect((overview.structuredContent as any).totalLaws).toBe(7);

    const rules = await handler.callTool('get_contract_audit_rules', { category: 'labor' });
    expect((rules.structuredContent as any).policy.limits.length).toBeGreaterThan(0);

    // 4. verify_legal_citations (chặn trích dẫn bịa, xác nhận trích dẫn thật)
    const firstChunk = landData.chunks[0];
    const validCheck = await handler.callTool('verify_legal_citations', {
      answerText: `Căn cứ ${firstChunk.fullReference}, việc sử dụng đất phải đúng quy hoạch.`,
      chunkIds: [firstChunk.chunkId],
      query: 'Nguyên tắc sử dụng đất theo Luật Đất đai 2024',
      sessionId: 'hermes-telegram-test',
    });
    expect((validCheck.structuredContent as any).isValid).toBe(true);
    expect((validCheck.structuredContent as any).persistedToSessions).toBe(true);
    const savedSessionId = (validCheck.structuredContent as any).sessionId;
    const savedMessages = await sessionStore.getRecentMessages(savedSessionId, 10);
    expect(savedMessages).toHaveLength(2);
    expect(savedMessages[0].role).toBe('user');
    expect(savedMessages[1].role).toBe('assistant');
    expect(savedMessages[1].isGrounded).toBe(true);

    const hallucinatedCheck = await handler.callTool('verify_legal_citations', {
      answerText: 'Theo Điều 999 Nghị định 999/2099/NĐ-CP thì không bị phạt.',
      chunkIds: [firstChunk.chunkId],
    });
    expect((hallucinatedCheck.structuredContent as any).isValid).toBe(false);
    expect((hallucinatedCheck.structuredContent as any).unverifiedCitations.length).toBeGreaterThan(0);

    // 5. report_legal_gap ghi vào unresolved_queries (unreviewed), không sửa legal_chunks
    const gapRes = await handler.callTool('report_legal_gap', {
      query: 'Quy định thuế chuyển nhượng đất mới nhất',
      userFeedback: 'Thiếu mức thuế thu nhập cá nhân khi bán đất',
      suggestedSourceUrl: 'https://vanban.chinhphu.vn/example',
    });
    expect(recordQuery).toHaveBeenCalledTimes(1);
    expect((gapRes.structuredContent as any).status).toBe('unreviewed');
    expect((gapRes.structuredContent as any).storageTarget).toBe('unresolved_queries');
  });

  it('t2: Gateway POST /mcp bảo vệ bởi x-api-key (401 khi thiếu key, 200 JSON-RPC khi hợp lệ)', async () => {
    const chunks = loadLandSampleChunks();
    const searchEngine = new LegalSearchEngine(chunks);
    const mcpHandler = new CivicLawMcpHandler({
      searchEngine,
      policyProvider: new DefaultContractPolicyProvider(),
    });

    const server = createApiGateway({
      config: {
        port: 0,
        security: { apiKey: 'mcp-secret-key-028' },
      },
      searchEngine,
      mcpHandler,
    });
    const router = (server as any).router;

    const invoke = (headers: Record<string, string>, body: unknown) =>
      new Promise<{ statusCode: number; body: any }>((resolve) => {
        let statusCode = 0;
        const payload = JSON.stringify(body);
        const listeners: Record<string, Function[]> = {};
        const req = {
          method: 'POST',
          url: '/mcp',
          headers: { 'content-type': 'application/json', ...headers },
          socket: { remoteAddress: '127.0.0.1' },
          on(ev: string, fn: Function) {
            listeners[ev] = listeners[ev] || [];
            listeners[ev].push(fn);
            return req;
          },
          destroy() {},
        } as unknown as IncomingMessage;

        const res = {
          headersSent: false,
          writeHead(code: number) {
            statusCode = code;
            return res;
          },
          setHeader() {},
          end(chunk?: string) {
            resolve({ statusCode, body: chunk ? JSON.parse(chunk) : null });
          },
        } as unknown as ServerResponse;

        void router.handle(req, res);
        setImmediate(() => {
          for (const fn of listeners['data'] || []) fn(Buffer.from(payload));
          for (const fn of listeners['end'] || []) fn();
        });
      });

    const unauth = await invoke({}, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(unauth.statusCode).toBe(401);

    const authed = await invoke(
      { 'x-api-key': 'mcp-secret-key-028' },
      { jsonrpc: '2.0', id: 1, method: 'tools/list' }
    );
    expect(authed.statusCode).toBe(200);
    expect(authed.body.result.tools.length).toBeGreaterThanOrEqual(5);
  });
});
