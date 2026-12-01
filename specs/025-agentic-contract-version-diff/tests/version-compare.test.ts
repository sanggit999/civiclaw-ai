import { describe, it, expect, vi, afterEach } from 'vitest';
import http from 'node:http';
import { ContractController } from '../../../src/api/controllers/contract-controller.js';
import { ContractLifecycleManager } from '../../../src/contract/contract-lifecycle-manager.js';
import { InMemoryContractVersionStore } from '../../../src/contract/in-memory-version-store.js';
import { CivicLawAgent, extractContractCompareInput } from '../../../src/agent/civic-law-agent.js';
import { ContextualRagPipeline } from '../../../src/session/pipeline.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';
import { IInputRouter } from '../../../src/session/input-router.js';
import { IQueryCondenser } from '../../../src/session/types.js';
import { IRagPipeline } from '../../../src/rag/types.js';
import { compareContractVersions } from '../../../admin/lib/api-client';

function invokeController(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>,
  url: string
): Promise<{ statusCode: number; body: any }> {
  return new Promise((resolve) => {
    let statusCode = 0;
    let raw = '';
    const req = { url, method: 'GET' } as http.IncomingMessage;
    const res = {
      writeHead(code: number) {
        statusCode = code;
      },
      end(chunk: string) {
        raw = chunk;
        resolve({ statusCode, body: JSON.parse(raw) });
      },
    } as unknown as http.ServerResponse;
    void handler(req, res);
  });
}

describe('Spec 025: Agentic Contract Version Diff', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('t1: GET /api/v1/contracts/compare so sánh 2 phiên bản hợp đồng & xử lý lỗi 400/404 chuẩn', async () => {
    const versionStore = new InMemoryContractVersionStore();
    const lifecycleManager = new ContractLifecycleManager({ versionStore });
    const controller = new ContractController(lifecycleManager, versionStore);

    // v1 có bẫy thử việc 90 ngày + lương 70%
    const v1 = await lifecycleManager.uploadAndAudit({
      title: 'HĐ Lao Động Thử Việc',
      category: 'labor',
      fileBuffer: 'Dieu 1: Thoi gian thu viec la 90 ngay va luong thu viec bang 70% luong chinh thuc.',
      fileName: 'hd_v1.txt',
      fileType: 'txt',
    });

    // Còn 1 bản -> trả 400 INSUFFICIENT_VERSIONS
    const singleErr = await invokeController(
      (req, res) => controller.handleCompareVersions(req, res),
      `/api/v1/contracts/compare?documentId=${v1.document.id}`
    );
    expect(singleErr.statusCode).toBe(400);
    expect(singleErr.body.error.code).toBe('INSUFFICIENT_VERSIONS');

    // v2 đã sửa đúng chuẩn 60 ngày & 85%
    await lifecycleManager.uploadAndAudit({
      documentId: v1.document.id,
      fileBuffer: 'Dieu 1: Thoi gian thu viec la 60 ngay va luong thu viec bang 85% luong chinh thuc.',
      fileName: 'hd_v2.txt',
      fileType: 'txt',
    });

    const okDefault = await invokeController(
      (req, res) => controller.handleCompareVersions(req, res),
      `/api/v1/contracts/compare?documentId=${v1.document.id}`
    );
    expect(okDefault.statusCode).toBe(200);
    expect(okDefault.body.data.comparison.status).toBe('IMPROVED');
    expect(okDefault.body.data.comparison.scoreDelta).toBeGreaterThan(0);
    expect(okDefault.body.data.comparison.resolvedViolations.length).toBeGreaterThan(0);

    const missingDoc = await invokeController(
      (req, res) => controller.handleCompareVersions(req, res),
      `/api/v1/contracts/compare?documentId=khong-ton-tai`
    );
    expect(missingDoc.statusCode).toBe(404);
  });

  it('t2: CivicLawAgent kích hoạt tool compare_contract_versions từ câu hỏi tự nhiên', async () => {
    const versionStore = new InMemoryContractVersionStore();
    const lifecycleManager = new ContractLifecycleManager({ versionStore });

    const v1 = await lifecycleManager.uploadAndAudit({
      title: 'Hợp đồng Thuê nhà Q1',
      category: 'rental',
      fileBuffer: 'Dieu 1: Ben A co quyen yeu cau Ben B don di trong vong 3 ngay.',
      fileName: 'thue_v1.txt',
      fileType: 'txt',
    });
    await lifecycleManager.uploadAndAudit({
      documentId: v1.document.id,
      fileBuffer: 'Dieu 1: Ben A phai bao truoc 30 ngay khi cham dut hop dong thue nha.',
      fileName: 'thue_v2.txt',
      fileType: 'txt',
    });

    const agent = new CivicLawAgent(undefined, { versionStore });
    const res = await agent.process({
      query: `Hãy so sánh phiên bản hợp đồng mã ${v1.document.id} bản 1 và bản 2 giúp tôi`,
    });

    expect(res.decision?.action).toBe('compare_contract_versions');
    expect(res.isGrounded).toBe(true);
    expect(res.fallbackTriggered).toBe(false);
    expect(res.answer).toContain('So Sánh Phiên Bản Hợp Đồng');
    expect(res.citations.length).toBeGreaterThan(0);
  });

  it('t3: Admin API compareContractVersions chuẩn hóa kết quả từ Gateway', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          documentId: 'doc-123',
          documentTitle: 'Hợp đồng A',
          previousVersion: 1,
          currentVersion: 2,
          comparison: {
            previousVersion: 1,
            currentVersion: 2,
            status: 'IMPROVED',
            scoreDelta: 40,
            summary: 'Đã sửa lỗi thử việc.',
            resolvedViolations: [
              {
                clauseTitle: 'Điều 1',
                riskLevel: 'RED_ILLEGAL',
                reason: 'Vượt 60 ngày',
                statutoryViolations: ['Khoản 2 Điều 25 Bộ luật Lao động 2019'],
              },
            ],
            newViolations: [],
          },
        },
      }),
    }) as unknown as typeof fetch;

    const diff = await compareContractVersions('doc-123', 1, 2);
    expect(diff.status).toBe('IMPROVED');
    expect(diff.scoreDelta).toBe(40);
    expect(diff.resolvedViolations).toHaveLength(1);
    expect(diff.newViolations).toHaveLength(0);
  });

  it('t4: extractContractCompareInput hỗ trợ doc-... & ContextualRagPipeline bypass InputRouter không cắt sang OUT_OF_SCOPE', async () => {
    expect(extractContractCompareInput('So sánh hợp đồng doc-123 bản 1 với bản 2')).toEqual({
      documentId: 'doc-123',
      v1: 1,
      v2: 2,
    });
    expect(extractContractCompareInput('Đối chiếu hợp đồng mã hopdong99 bản 1 và bản 3')).toEqual({
      documentId: 'hopdong99',
      v1: 1,
      v2: 3,
    });

    const versionStore = new InMemoryContractVersionStore();
    const lifecycleManager = new ContractLifecycleManager({ versionStore });
    const v1 = await lifecycleManager.uploadAndAudit({
      title: 'HĐ Lao động Test Bypass',
      category: 'labor',
      fileBuffer: 'Dieu 1: Thoi gian thu viec la 90 ngay.',
      fileName: 'hd_v1.txt',
      fileType: 'txt',
    });
    await lifecycleManager.uploadAndAudit({
      documentId: v1.document.id,
      fileBuffer: 'Dieu 1: Thoi gian thu viec la 60 ngay.',
      fileName: 'hd_v2.txt',
      fileType: 'txt',
    });

    const mockOosRouter: IInputRouter = {
      route: vi.fn(async () => ({
        intent: 'OUT_OF_SCOPE' as const,
        persona: { userPronoun: 'bạn', assistantPronoun: 'tôi', formality: 'neutral' as const },
        isTopicShift: false,
        isFollowUp: false,
        standaloneQuery: 'out of scope',
        outOfScopeTopic: 'Hợp đồng',
        usedLlm: true,
      })),
    };
    const dummyCondenser: IQueryCondenser = {
      condenseQuery: vi.fn(async (q: string) => ({
        originalQuery: q,
        standaloneQuery: q,
        isCondensed: false,
      })),
    };
    const dummyRag: IRagPipeline = {
      query: vi.fn(async () => ({
        answer: 'unused',
        isGrounded: false,
        confidenceScore: 0,
        citations: [],
        verifiedSources: [],
        fallbackTriggered: true,
      })),
    };
    const agent = new CivicLawAgent(undefined, { versionStore });
    const contextual = new ContextualRagPipeline(
      new InMemorySessionStore(),
      dummyCondenser,
      dummyRag,
      undefined,
      agent,
      undefined,
      mockOosRouter
    );

    const chatRes = await contextual.chat({
      query: `So sánh hợp đồng ${v1.document.id} bản 1 và bản 2 giúp tôi`,
    });

    expect(mockOosRouter.route).not.toHaveBeenCalled();
    expect(chatRes.isGrounded).toBe(true);
    expect(chatRes.fallbackTriggered).toBe(false);
    expect(chatRes.answer).toContain('So Sánh Phiên Bản Hợp Đồng');
  });
});
