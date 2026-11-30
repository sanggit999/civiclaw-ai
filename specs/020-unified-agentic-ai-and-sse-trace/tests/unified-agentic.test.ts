import { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { streamChatMessage } from '../../../admin/lib/api-client.js';
import { httpClient } from '../../../admin/lib/http-client.js';
import {
  CivicLawAgent,
  decomposeMultiIntentQuery,
  isContractClauseAuditRequest,
} from '../../../src/agent/civic-law-agent.js';
import { ChatController } from '../../../src/api/controllers/chat-controller.js';
import { ContractAuditorAgent } from '../../../src/contract/contract-auditor-agent.js';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';
import { GroundedRagPipeline, createRetrieverFromSearchEngine } from '../../../src/rag/pipeline.js';
import { ILlmProvider } from '../../../src/rag/types.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';
import { ContextualRagPipeline } from '../../../src/session/pipeline.js';
import { RuleAndLlmQueryCondenser } from '../../../src/session/query-condenser.js';

const testChunks: LegalChunk[] = [
  {
    id: 'a20-moto',
    docNumber: '168/2024/NĐ-CP',
    domain: 'TRAFFIC',
    article: 'Điều 7',
    content: 'Phạt tiền từ 4.000.000 đồng đến 6.000.000 đồng đối với người điều khiển xe mô tô không chấp hành hiệu lệnh của đèn tín hiệu giao thông.',
    fullReference: 'Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP',
    keywords: ['xe mô tô', 'không chấp hành hiệu lệnh', 'đèn tín hiệu giao thông', 'vượt đèn đỏ'],
  },
  {
    id: 'a20-car',
    docNumber: '168/2024/NĐ-CP',
    domain: 'TRAFFIC',
    article: 'Điều 6',
    content: 'Phạt tiền từ 18.000.000 đồng đến 20.000.000 đồng đối với người điều khiển xe ô tô không chấp hành hiệu lệnh của đèn tín hiệu giao thông.',
    fullReference: 'Điểm b Khoản 9 Điều 6 Nghị định 168/2024/NĐ-CP',
    keywords: ['xe ô tô', 'không chấp hành hiệu lệnh', 'đèn tín hiệu giao thông', 'vượt đèn đỏ'],
  },
  {
    id: 'a20-labor',
    docNumber: '45/2019/QH14',
    domain: 'LABOR',
    article: 'Điều 25',
    content: 'Thời gian thử việc không quá 60 ngày đối với công việc có chức danh nghề cần trình độ chuyên môn kỹ thuật từ cao đẳng trở lên.',
    fullReference: 'Điều 25 Bộ luật Lao động 2019',
    keywords: ['thời gian thử việc', '60 ngày'],
  },
];

describe('Spec 020 - Unified Multi-Tool Agentic AI & Real SSE Trace', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('Lát 1 (BDD 1): CivicLawAgent định tuyến điều khoản hợp đồng sang audit_contract_clause bằng rawUserQuery, không cướp câu hỏi thường', async () => {
    const engine = new LegalSearchEngine(testChunks);
    const mockLlm: ILlmProvider = {
      generate: vi.fn().mockResolvedValue({
        text: 'Thời gian thử việc tối đa 60 ngày theo [Điều 25 Bộ luật Lao động 2019].',
      }),
    };
    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: vi.fn().mockResolvedValue(null) },
      mockLlm,
      new RegexCitationVerifier()
    );

    const agent = new CivicLawAgent(undefined, {
      ragPipeline: rag,
      llmProvider: mockLlm,
      searchEngine: engine,
      contractAuditor: new ContractAuditorAgent(),
    });

    // 1. Gửi điều khoản hợp đồng qua Chat (giả lập standaloneQuery bị rút gọn, rawUserQuery giữ nguyên số liệu)
    const auditRes = await agent.process({
      query: 'thoi gian thu viec hop dong lao dong',
      rawUserQuery:
        'Kiểm tra giúp mình điều khoản hợp đồng lao động này: Điều 2: Thời gian thử việc 90 ngày và lương bằng 70% lương chính thức.',
    });

    expect(auditRes.decision?.action).toBe('audit_contract_clause');
    expect(auditRes.metadata?.agentMode).toBe('AUDIT_CONTRACT_CLAUSE');
    expect(auditRes.metadata?.riskTier).toBe('HIGH_RISK');
    expect(auditRes.answer).toContain('TRÁI LUẬT');
    expect(auditRes.citations.some((c) => c.fullReference.includes('Điều 25'))).toBe(true);

    // 2. Câu hỏi pháp luật thông thường ("Hợp đồng vô hiệu..." / "thử việc 90 ngày không?") vẫn đi search_legal_code
    const normalRes = await agent.process({
      query: 'thời gian thử việc cao đẳng',
      rawUserQuery: 'Người sử dụng lao động có được áp dụng thời gian thử việc 90 ngày không?',
    });
    expect(normalRes.decision?.action).toBe('search_legal_code');
  });

  it('Lát 2 (BDD 2): Bounded Multi-Query Decomposition tách tối đa maxSubQueries=2, chạy song song và gộp trích dẫn không trùng', async () => {
    const subQueries = decomposeMultiIntentQuery(
      'So sánh mức phạt không chấp hành hiệu lệnh đèn tín hiệu giao thông giữa xe mô tô và xe ô tô',
      2
    );
    expect(subQueries).toHaveLength(2);
    expect(subQueries[0].toLowerCase()).toContain('xe mô tô');
    expect(subQueries[1].toLowerCase()).toContain('xe ô tô');

    const engine = new LegalSearchEngine(testChunks);
    const mockLlm: ILlmProvider = {
      generate: vi.fn(async (prompt: string) => {
        if (prompt.includes('tổng hợp câu trả lời')) {
          return {
            text:
              'Xe mô tô phạt 4–6 triệu theo [Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP], còn xe ô tô phạt 18–20 triệu theo [Điểm b Khoản 9 Điều 6 Nghị định 168/2024/NĐ-CP].',
          };
        }
        if (prompt.includes('ô tô')) {
          return {
            text: 'Xe ô tô bị phạt 18-20 triệu theo [Điểm b Khoản 9 Điều 6 Nghị định 168/2024/NĐ-CP].',
          };
        }
        return {
          text: 'Xe mô tô bị phạt 4-6 triệu theo [Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP].',
        };
      }),
    };

    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: vi.fn().mockResolvedValue(null) },
      mockLlm,
      new RegexCitationVerifier()
    );

    const agent = new CivicLawAgent(
      { enableMultiQueryDecomposition: true, maxSubQueries: 2 },
      { ragPipeline: rag, llmProvider: mockLlm, searchEngine: engine }
    );

    const multiRes = await agent.process({
      query:
        'So sánh mức phạt không chấp hành hiệu lệnh của đèn tín hiệu giao thông giữa xe mô tô và xe ô tô',
    });

    expect(multiRes.metadata?.agentMode).toBe('MULTI_QUERY_SYNTHESIS');
    expect(multiRes.isGrounded).toBe(true);
    expect(multiRes.citations.some((c) => c.docNumber === '168/2024/NĐ-CP' && c.article === 'Điều 7')).toBe(
      true
    );
    expect(multiRes.citations.some((c) => c.docNumber === '168/2024/NĐ-CP' && c.article === 'Điều 6')).toBe(
      true
    );
    expect(multiRes.thoughtTrace?.some((t) => t.includes('[Decomposition]'))).toBe(true);
  });

  it('Lát 3 (BDD 3): ChatController.handleChatStream phát real SSE progress + thoughtTrace & browser streamChatMessage parse đúng SSE', async () => {
    const engine = new LegalSearchEngine(testChunks);
    const mockLlm: ILlmProvider = {
      generate: vi.fn().mockResolvedValue({
        text: 'Mức phạt xe mô tô là 4–6 triệu theo [Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP].',
      }),
    };
    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: vi.fn().mockResolvedValue(null) },
      mockLlm,
      new RegexCitationVerifier()
    );
    const agent = new CivicLawAgent(undefined, {
      ragPipeline: rag,
      llmProvider: mockLlm,
      searchEngine: engine,
    });
    const contextual = new ContextualRagPipeline(
      new InMemorySessionStore(),
      new RuleAndLlmQueryCondenser(mockLlm),
      rag,
      undefined,
      agent
    );

    const controller = new ChatController(contextual);
    const writtenChunks: string[] = [];
    const req = Object.assign(
      Readable.from([
        Buffer.from(
          JSON.stringify({ query: 'xe mô tô không chấp hành hiệu lệnh đèn tín hiệu giao thông' })
        ),
      ]),
      {
        method: 'POST',
        url: '/api/v1/chat/stream',
        headers: { 'content-type': 'application/json' },
      }
    ) as unknown as IncomingMessage;
    const res = {
      writeHead: vi.fn(),
      flushHeaders: vi.fn(),
      write: vi.fn((chunk: string) => {
        writtenChunks.push(chunk);
        return true;
      }),
      end: vi.fn(),
      on: vi.fn(),
    } as unknown as ServerResponse;

    await controller.handleChatStream(req, res);
    const sseOutput = writtenChunks.join('');

    expect(sseOutput).toContain('event: progress');
    expect(sseOutput).toContain('"phase":"CONDENSING"');
    expect(sseOutput).toContain('"phase":"ROUTING"');
    expect(sseOutput).toContain('"phase":"TOOL_CALL"');
    expect(sseOutput).toContain('event: done');
    expect(sseOutput).toContain('"thoughtTrace"');

    // Kiểm chứng browser streamChatMessage đọc chuẩn luồng SSE thực từ Gateway
    const encoder = new TextEncoder();
    const sseStream = new ReadableStream({
      start(c) {
        c.enqueue(encoder.encode(sseOutput));
        c.close();
      },
    });
    vi.stubGlobal('window', {});
    global.fetch = vi.fn().mockResolvedValue(
      new Response(sseStream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      })
    );

    const phases: string[] = [];
    const tokens: string[] = [];
    const clientResult = await streamChatMessage(
      { query: 'xe mô tô vượt đèn đỏ' },
      (t) => tokens.push(t),
      (phase) => phases.push(phase)
    );

    expect(phases).toEqual(expect.arrayContaining(['CONDENSING', 'ROUTING', 'TOOL_CALL']));
    expect(tokens.join('')).toContain('Nghị định 168/2024/NĐ-CP');
    expect(clientResult.thoughtTrace?.length).toBeGreaterThan(0);
    expect(clientResult.isGrounded).toBe(true);
  });

  it('Lát 1b (BDD 1 Edge Cases): Chống false-positive trích điều luật & hỗ trợ câu không dấu/ngắn kèm giữ nguyên category', async () => {
    // 1. Không cướp câu hỏi tra cứu điều văn bản luật
    expect(
      isContractClauseAuditRequest('Điều 25. Thời gian thử việc theo Bộ luật Lao động 2019 là bao lâu?')
    ).toBe(false);
    expect(
      isContractClauseAuditRequest('Theo Khoản 1. Điều 7 Nghị định 168/2024 thì phạt bao nhiêu?')
    ).toBe(false);
    expect(isContractClauseAuditRequest('Hợp đồng vô hiệu là gì?')).toBe(false);

    // 2. Bắt đúng điều khoản ngắn/không dấu thiếu dấu hai chấm
    expect(isContractClauseAuditRequest('kiem tra dieu khoan thu viec 90 ngay luong 70%')).toBe(true);
    expect(
      isContractClauseAuditRequest('check hop dong thue nha bao truoc 3 ngay co hop le khong')
    ).toBe(true);
    expect(isContractClauseAuditRequest('dieu 2 thu viec 90 ngay co trai luat khong')).toBe(true);

    // 3. Giữ nguyên category='labor' khi cắt bỏ tiền tố trước dấu ':'
    const agent = new CivicLawAgent(undefined, {
      contractAuditor: new ContractAuditorAgent(),
    });
    const prefixAudit = await agent.process({
      query:
        'Kiểm tra điều khoản hợp đồng lao động này: Nếu nghỉ việc thì không được hưởng lương tháng cuối',
      rawUserQuery:
        'Kiểm tra điều khoản hợp đồng lao động này: Nếu nghỉ việc thì không được hưởng lương tháng cuối',
    });
    expect(prefixAudit.decision?.action).toBe('audit_contract_clause');
    expect(prefixAudit.metadata?.contractCategory).toBe('labor');
    expect(prefixAudit.metadata?.redCount).toBeGreaterThan(0);
  });

  it('Lát 2b (BDD 2 Edge Cases): Guard chống lọt hallucination khi fallback về structuredAnswer & chỉ ghi 1 Gap khi cả 2 vế miss', async () => {
    const engine = new LegalSearchEngine(testChunks);
    const recordQuerySpy = vi.fn().mockResolvedValue(null);
    const hallucinationLlm: ILlmProvider = {
      generate: vi.fn(async (prompt: string) => {
        if (prompt.includes('tổng hợp câu trả lời')) {
          throw new Error('429 Quota exceeded during synthesis');
        }
        if (prompt.includes('ô tô')) {
          // Cố tình bịa điều luật giả không có trong nguồn để kích hoạt !isGrounded && !fallbackTriggered
          return { text: 'Phạt ảo 999 triệu theo [Điều 999 Luật Không Tồn Tại 2099].' };
        }
        return {
          text: 'Xe mô tô bị phạt 4-6 triệu theo [Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP].',
        };
      }),
    };
    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: recordQuerySpy },
      hallucinationLlm,
      new RegexCitationVerifier()
    );
    const agent = new CivicLawAgent(
      { enableMultiQueryDecomposition: true, maxSubQueries: 2 },
      { ragPipeline: rag, llmProvider: hallucinationLlm, searchEngine: engine }
    );

    const partialRes = await agent.process({
      query:
        'So sánh mức phạt không chấp hành hiệu lệnh đèn tín hiệu giao thông giữa xe mô tô và xe ô tô',
    });
    expect(partialRes.answer).not.toContain('999 triệu');
    expect(partialRes.isGrounded).toBe(false);
    expect(partialRes.thoughtTrace?.some((t) => t.includes('Observation:'))).toBe(true);

    // Khi cả 2 vế đều miss ngoài DB -> recordQuery chỉ được gọi đúng 1 lần
    recordQuerySpy.mockClear();
    const allMissRes = await agent.process({
      query:
        'So sánh thuế phóng vệ tinh quỹ đạo tầm thấp giữa tàu vũ trụ tư nhân với trạm không gian',
    });
    expect(allMissRes.fallbackTriggered).toBe(true);
    expect(recordQuerySpy).toHaveBeenCalledTimes(1);
  });

  it('Lát 3b (BDD 3 Edge Cases): streamChatMessage tách UTF-8 chunk nhỏ, hỗ trợ CRLF, error string và fallback HTTP 404', async () => {
    vi.stubGlobal('window', {});
    const encoder = new TextEncoder();

    // 1. Stream CRLF với chunk 5 bytes cắt ngang ký tự tiếng Việt UTF-8
    const rawSse =
      'event: progress\r\ndata: {"phase":"TOOL_CALL","message":"Đang kiểm tra"}\r\n\r\n' +
      'event: token\r\ndata: {"chunk":"Tiếng Việt chuẩn xác"}\r\n\r\n' +
      'event: done\r\ndata: {"sessionId":"s-utf8","isGrounded":true,"confidenceScore":0.9}\r\n\r\n';
    const bytes = encoder.encode(rawSse);
    const chunkedStream = new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 5) {
          c.enqueue(bytes.slice(i, i + 5));
        }
        c.close();
      },
    });
    global.fetch = vi.fn().mockResolvedValueOnce(
      new Response(chunkedStream, {
        status: 200,
        headers: { 'Content-Type': 'TEXT/EVENT-STREAM; charset=utf-8' },
      })
    );
    const outTokens: string[] = [];
    const okRes = await streamChatMessage({ query: 'test utf8' }, (t) => outTokens.push(t));
    expect(outTokens.join('')).toBe('Tiếng Việt chuẩn xác');
    expect(okRes.sessionId).toBe('s-utf8');

    // 2. Event error dạng string thuần
    const errSse = 'event: error\r\ndata: "Quá tải hàng đợi"\r\n\r\n';
    global.fetch = vi.fn().mockResolvedValueOnce(
      new Response(errSse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    );
    await expect(streamChatMessage({ query: 'test error' }, () => {})).rejects.toThrow(
      'Quá tải hàng đợi'
    );

    // 3. HTTP 404 tại /chat/stream -> tự động fallback về sendChatMessage
    global.fetch = vi.fn().mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    vi.spyOn(httpClient, 'post').mockResolvedValueOnce({
      success: true,
      data: {
        sessionId: 'fallback-404',
        query: 'test 404',
        answer: 'Phản hồi fallback REST thành công.',
        citations: [],
        isGrounded: true,
        confidenceScore: 0.85,
      },
    });
    const fbTokens: string[] = [];
    const fbRes = await streamChatMessage({ query: 'test 404' }, (t) => fbTokens.push(t));
    expect(fbRes.sessionId).toBe('fallback-404');
    expect(fbTokens.join('')).toContain('Phản hồi fallback REST');
  });
});
