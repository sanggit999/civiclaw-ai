import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { IncomingMessage, ServerResponse } from 'node:http';
import { EventEmitter } from 'node:events';
import { ContractAuditorAgent } from '../../../src/contract/contract-auditor-agent.js';
import { ContractLifecycleManager } from '../../../src/contract/contract-lifecycle-manager.js';
import { ContractController } from '../../../src/api/controllers/contract-controller.js';
import { auditContractDirect, fetchContractVersions, updateSystemConfig } from '../../../admin/lib/api-client';
import { HttpError } from '../../../admin/lib/http-client';

function createMockReq(rawBody: unknown, isRawString = false): IncomingMessage {
  const req = new EventEmitter() as unknown as IncomingMessage;
  req.headers = { 'content-type': 'application/json' };
  req.method = 'POST';
  process.nextTick(() => {
    req.emit('data', Buffer.from(isRawString ? String(rawBody) : JSON.stringify(rawBody)));
    req.emit('end');
  });
  return req;
}

function createMockRes(): { res: ServerResponse; getStatus: () => number; getBody: () => any } {
  let status = 200;
  let output = '';
  const res = {
    writeHead: (code: number) => {
      status = code;
      return res;
    },
    setHeader: () => {},
    write: (chunk: string) => {
      output += chunk;
      return true;
    },
    end: (chunk?: string) => {
      if (chunk) output += chunk;
    },
  } as unknown as ServerResponse;
  return {
    res,
    getStatus: () => status,
    getBody: () => JSON.parse(output || '{}'),
  };
}

describe('Spec 017 - Đồng bộ Admin Contracts, Configs & Sessions', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('Lát 1a (BDD 1): ContractAuditorAgent bắt chính xác cả 90 ngày thử việc lẫn lương 70% kể cả tiếng Việt KHÔNG DẤU', async () => {
    const agent = new ContractAuditorAgent();
    const unaccentedReport = await agent.auditContract(
      'Dieu 1: Thoi gian thu viec la 90 ngay va muc luong thu viec bang 70% muc luong chinh thuc.',
      'labor'
    );

    expect(unaccentedReport.riskTier).toBe('HIGH_RISK');
    expect(unaccentedReport.findings.length).toBeGreaterThan(0);
    const finding = unaccentedReport.findings[0];
    expect(finding.riskLevel).toBe('RED_ILLEGAL');
    expect(finding.statutoryViolations.some((v) => v.includes('Điều 25'))).toBe(true);
    expect(finding.statutoryViolations.some((v) => v.includes('Điều 26'))).toBe(true);
    expect(unaccentedReport.missingClauses.length).toBeGreaterThan(0);
  });

  it('Lát 1b (BDD 1): auditContractDirect hỗ trợ AUTO detect, unwrap version/missingClauses, chặn mock trên 400 & timeout', async () => {
    const lifecycle = new ContractLifecycleManager();
    const controller = new ContractController(lifecycle);

    let capturedRequestBody: Record<string, any> | null = null;
    global.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/contracts/audit')) {
        capturedRequestBody = JSON.parse(String(init?.body || '{}'));
        const req = createMockReq(capturedRequestBody);
        const mockRes = createMockRes();
        await controller.handleAudit(req, mockRes.res);
        const json = mockRes.getBody();
        return {
          ok: mockRes.getStatus() < 400,
          status: mockRes.getStatus(),
          json: async () => json,
          text: async () => JSON.stringify(json),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { documentId: 'doc-1', totalVersions: 1, versions: [] } }),
      } as unknown as Response;
    });

    // Chế độ AUTO không gửi category ép cứng, để backend tự nhận diện 'labor'
    const report = await auditContractDirect(
      'Dieu 1: Thoi gian thu viec la 90 ngay, tien luong thu viec bang 70% luong chinh thuc.',
      'AUTO'
    );

    expect(capturedRequestBody).not.toBeNull();
    expect(capturedRequestBody?.content).toContain('90 ngay');
    expect(capturedRequestBody?.category).toBeUndefined();
    expect(report.errorMessage).toBeUndefined();
    expect(report.overallRisk).toBe('RED');
    expect(report.findings[0].legalBasis).toContain('Điều 25');
    expect(report.findings[0].legalBasis).toContain('Điều 26');
    expect(report.missingClauses && report.missingClauses.length).toBeGreaterThan(0);
    expect(report.documentId).toBeDefined();
    expect(report.versionNumber).toBe(1);

    // HTTP 400 -> không rơi về mock RENTAL giả
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({
        success: false,
        error: { code: 'BAD_REQUEST', message: 'Trường "content" không được để trống.' },
      }),
      text: async () => '{"success":false}',
    });
    const errReport = await auditContractDirect('   ', 'LABOR');
    expect(errReport.errorMessage).toContain('content');
    expect(errReport.findings).toHaveLength(0);

    // Timeout (AbortError -> HttpError isTimeout: true) -> không rơi về mock RENTAL giả
    global.fetch = vi.fn().mockRejectedValue(
      new HttpError({ message: 'Request timeout after 25000ms', status: 0, isTimeout: true })
    );
    const timeoutReport = await auditContractDirect('Hợp đồng dài...', 'LABOR');
    expect(timeoutReport.errorMessage).toContain('timeout');
    expect(timeoutReport.findings).toHaveLength(0);

    // fetchContractVersions
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          documentId: 'doc-xyz',
          totalVersions: 2,
          versions: [
            { versionNumber: 1, fileName: 'v1.txt', createdAt: '2026-11-28T00:00:00Z' },
            { versionNumber: 2, fileName: 'v2.txt', createdAt: '2026-11-28T01:00:00Z' },
          ],
        },
      }),
    });
    const versions = await fetchContractVersions('doc-xyz');
    expect(versions).toHaveLength(2);
    expect(versions[1].versionNumber).toBe(2);
  });

  it('Lát 1c: ContractController validate JSON hỏng, content không phải chuỗi (400) & documentId không tồn tại (404)', async () => {
    const controller = new ContractController(new ContractLifecycleManager());

    const invalidJsonRes = createMockRes();
    await controller.handleAudit(createMockReq('{bad-json', true), invalidJsonRes.res);
    expect(invalidJsonRes.getStatus()).toBe(400);

    const nonStringRes = createMockRes();
    await controller.handleAudit(createMockReq({ content: 12345 }), nonStringRes.res);
    expect(nonStringRes.getStatus()).toBe(400);

    const notFoundRes = createMockRes();
    await controller.handleAudit(
      createMockReq({ content: 'Điều 1: Thử việc', documentId: 'doc-not-exist-999' }),
      notFoundRes.res
    );
    expect(notFoundRes.getStatus()).toBe(404);
  });

  it('Lát 2 (BDD 2): PUT /api/configs dùng upsert, validate trust boundary & updateSystemConfig không nuốt lỗi HTTP', async () => {
    const upsertMock = vi.fn().mockResolvedValue({ error: null });
    const fromMock = vi.fn().mockReturnValue({ upsert: upsertMock });

    vi.doMock('@/lib/supabase-server', () => ({
      getSupabaseServerClient: () => ({ from: fromMock }),
    }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));

    const { PUT } = await import('../../../admin/app/api/configs/route.js');

    // Reject disallowed key -> 400
    const badKeyRes = await PUT(
      new Request('http://localhost:3000/api/configs', {
        method: 'PUT',
        body: JSON.stringify({ key: 'unknown_secret_key', value: 1 }),
      })
    );
    expect(badKeyRes.status).toBe(400);

    // Reject confidence_threshold > 1 -> 400
    const badThreshRes = await PUT(
      new Request('http://localhost:3000/api/configs', {
        method: 'PUT',
        body: JSON.stringify({ key: 'confidence_threshold', value: 1.5 }),
      })
    );
    expect(badThreshRes.status).toBe(400);

    // Accept valid search_weights including weight = 0 -> 200 + upsert + gatewayReloaded
    const okRes = await PUT(
      new Request('http://localhost:3000/api/configs', {
        method: 'PUT',
        body: JSON.stringify({
          key: 'search_weights',
          value: { keyword: 0.25, unigram: 0.35, bigram: 0.4, citationArticleBonus: 0.35, citationDocBonus: 0 },
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { success: boolean; gatewayReloaded: boolean };
    expect(okJson.success).toBe(true);
    expect(okJson.gatewayReloaded).toBe(true);
    expect(upsertMock).toHaveBeenCalledTimes(1);

    // Client updateSystemConfig surfaces HTTP 400 errorMessage instead of returning success: true
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ error: 'confidence_threshold không hợp lệ' }),
    });
    const clientErr = await updateSystemConfig('confidence_threshold', 2);
    expect(clientErr.success).toBe(false);
    expect(clientErr.errorMessage).toContain('confidence_threshold');
  });

  it('Lát 3 (BDD 3): GET /api/sessions giữ nguyên GroundedCitation (fullReference, docNumber...) và standaloneQuery', async () => {
    const orderMock = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'm1',
          session_id: 's-real-1',
          role: 'user',
          content: 'vuot den do xe may',
          standalone_query: 'xe mô tô không chấp hành hiệu lệnh của đèn tín hiệu giao thông',
          citations: [],
          is_grounded: true,
          created_at: '2026-11-28T10:00:00Z',
        },
        {
          id: 'm2',
          session_id: 's-real-1',
          role: 'assistant',
          content: 'Phạt tiền 4.000.000 - 6.000.000 đồng.',
          standalone_query: null,
          citations: [
            {
              docNumber: '168/2024/NĐ-CP',
              article: 'Điều 7',
              clause: 'Khoản 7',
              point: 'Điểm c',
              fullReference: 'Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP',
              isVerified: true,
            },
          ],
          is_grounded: true,
          created_at: '2026-11-28T10:00:02Z',
        },
      ],
      error: null,
    });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fromMock = vi.fn().mockReturnValue({ select: selectMock });

    vi.doMock('@/lib/supabase-server', () => ({
      getSupabaseServerClient: () => ({ from: fromMock }),
    }));

    const { GET } = await import('../../../admin/app/api/sessions/route.js');
    const res = await GET(new Request('http://localhost:3000/api/sessions?id=s-real-1'));
    expect(res.status).toBe(200);
    const msgs = (await res.json()) as Array<Record<string, any>>;
    expect(msgs).toHaveLength(2);
    expect(msgs[0].standaloneQuery).toBe('xe mô tô không chấp hành hiệu lệnh của đèn tín hiệu giao thông');
    expect(msgs[1].citations[0].fullReference).toBe('Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP');
  });
});
