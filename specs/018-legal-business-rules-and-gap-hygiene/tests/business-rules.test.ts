import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ContractAuditorAgent } from '../../../src/contract/contract-auditor-agent.js';
import { StatutoryLimitChecker } from '../../../src/contract/statutory-limit-checker.js';
import { SupabaseContractPolicyProvider } from '../../../src/contract/policy-provider.js';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';
import {
  GroundedRagPipeline,
  createRetrieverFromSearchEngine,
} from '../../../src/rag/pipeline.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { ILlmProvider } from '../../../src/rag/types.js';
import { updateUnresolvedQueryStatus } from '../../../admin/lib/api-client';

const sampleChunks: LegalChunk[] = [
  {
    id: '168_D7_K2_Ph',
    docNumber: '168/2024/NĐ-CP',
    domain: 'TRAFFIC',
    article: 'Điều 7',
    clause: 'Khoản 2',
    point: 'Điểm h',
    fullReference: 'Điểm h Khoản 2 Điều 7 Nghị định 168/2024/NĐ-CP',
    content:
      'Phạt tiền từ 400.000 đồng đến 600.000 đồng đối với người điều khiển xe mô tô không đội mũ bảo hiểm.',
    keywords: ['mũ bảo hiểm', 'xe mô tô'],
  },
];

describe('Spec 018 - Nghiệp vụ Hợp đồng Mới & Knowledge Gap Hygiene', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllGlobals();
  });

  it('Lát 1a (BDD 1): Bắt bẫy quỵt lương & miễn đóng BHXH (kể cả viết tắt BHXH / không bắt nhầm ca hợp lệ)', async () => {
    const agent = new ContractAuditorAgent();
    const laborTrapContract = `
HỢP ĐỒNG LAO ĐỘNG
Điều 1: Nếu người lao động nghỉ việc vì bất kỳ lý do gì thì không được thanh toán lương của tháng đó.
Điều 2: Công ty không đóng bhxh cho nhân viên; người lao động tự túc theo quy định.
Điều 3: Khi nghỉ không phép quá 03 ngày thì không trả lương những ngày nghỉ đó; khi nghỉ việc không được nhận lương tháng 13.
Điều 4: Hợp đồng lao động thời hạn dưới 01 tháng nên công ty không có trách nhiệm đóng bảo hiểm xã hội bắt buộc.
`;
    const report = await agent.auditContract(laborTrapContract, 'labor');
    expect(report.riskTier).toBe('HIGH_RISK');
    expect(report.findings[0].riskLevel).toBe('RED_ILLEGAL');
    expect(report.findings[0].statutoryViolations.some((v) => v.includes('Điều 94') || v.includes('Điều 48'))).toBe(true);
    expect(report.findings[1].riskLevel).toBe('RED_ILLEGAL');
    expect(report.findings[1].statutoryViolations.some((v) => v.includes('Điều 168'))).toBe(true);
    // Ca hợp lệ (nghỉ không phép / lương tháng 13 / HĐ dưới 1 tháng) không bị bắt nhầm
    expect(report.findings[2].riskLevel).toBe('GREEN_SAFE');
    expect(report.findings[3].riskLevel).toBe('GREEN_SAFE');
  });

  it('Lát 1b (BDD 1): Bắt chủ nhà đuổi đi < 30 ngày (kể cả khi viết chung hoàn cọc) & xiết nợ thế chấp (không bắt nhầm khởi kiện Tòa án)', async () => {
    // 1. Rental notice < 30 ngày (có dấu, không dấu, và viết gộp với hoàn cọc)
    const rentalViolate = StatutoryLimitChecker.checkRentalNoticeDays(
      'Bên A có toàn quyền đơn phương chấm dứt hợp đồng và yêu cầu Bên B dọn đi trong vòng 03 ngày, hoàn cọc nếu không hư hỏng.'
    );
    expect(rentalViolate.isViolation).toBe(true);
    expect(rentalViolate.statutoryCitation).toContain('Điều 172 Luật Nhà ở 2023');

    const rentalUnaccented = StatutoryLimitChecker.checkRentalNoticeDays(
      'Ben A don phuong cham dut hop dong va yeu cau don di trong 5 ngay.'
    );
    expect(rentalUnaccented.isViolation).toBe(true);

    // Không bắt nhầm hạn chậm trả tiền thuê 05 ngày hoặc báo trước 30 ngày
    expect(
      StatutoryLimitChecker.checkRentalNoticeDays(
        'Nếu Bên B chậm trả tiền thuê quá thời hạn 05 ngày, Bên A có quyền đơn phương chấm dứt hợp đồng.'
      ).isViolation
    ).toBe(false);
    expect(
      StatutoryLimitChecker.checkRentalNoticeDays(
        'Bên đơn phương chấm dứt hợp đồng thuê nhà phải báo trước ít nhất 30 ngày bằng văn bản.'
      ).isViolation
    ).toBe(false);

    // 2. Loan collateral seizure (bắt xiết nợ trái luật & không bắt nhầm yêu cầu Tòa án giải quyết)
    const agent = new ContractAuditorAgent();
    const loanReport = await agent.auditContract(
      `GIẤY VAY TIỀN
Điều 1: Lãi suất vay là 3%/tháng (36%/năm).
Điều 2: Nếu chậm trả quá 05 ngày, Bên cho vay có quyền tịch thu tài sản thế chấp là xe máy mà không cần qua thủ tục đấu giá hay cơ quan tòa án.
Điều 3: Nếu Bên vay vi phạm, Bên cho vay có quyền yêu cầu Tòa án giải quyết để thu hồi tài sản thế chấp hoặc bán đấu giá theo quy định pháp luật.
Điều 4: Neu cham tra no, Ben cho vay co quyen tu y thu hoi va siet no tai san ma khong can khoi kien.`,
      'civil_loan'
    );
    expect(loanReport.findings[0].riskLevel).toBe('RED_ILLEGAL');
    expect(loanReport.findings[1].riskLevel).toBe('RED_ILLEGAL');
    expect(loanReport.findings[1].statutoryViolations.some((v) => v.includes('Điều 299'))).toBe(true);
    expect(loanReport.findings[2].riskLevel).toBe('GREEN_SAFE');
    expect(loanReport.findings[3].riskLevel).toBe('RED_ILLEGAL');
  });

  it('Lát 1c (BDD 1): SupabaseContractPolicyProvider tự động merge rule mặc định mới nếu DB lưu policy cũ', async () => {
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: {
        value: {
          category: 'labor',
          title: 'Policy cũ trên DB',
          limits: [
            {
              metric: 'probation_days',
              threshold: 45,
              unit: 'days',
              statutoryCitation: 'Custom DB 45 ngày',
              reasonTemplate: 'Quá {threshold} ngày',
            },
          ],
          prohibitions: [],
          mandatoryClauses: [],
        },
      },
      error: null,
    });
    const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fakeSupabase = { from: vi.fn().mockReturnValue({ select: selectMock }) } as any;

    const provider = new SupabaseContractPolicyProvider(fakeSupabase);
    const merged = await provider.getPolicy('labor');

    const probationLimit = merged.limits.find((l) => l.metric === 'probation_days');
    expect(probationLimit?.threshold).toBe(45);
    expect(merged.limits.some((l) => l.metric === 'probation_salary_min')).toBe(true);
    expect(merged.prohibitions.some((p) => p.id === 'unpaid_earned_wages')).toBe(true);
  });

  it('Lát 2 (BDD 2): Không ghi rác Knowledge Gap ở Vòng 1 nếu Vòng 2 trúng; vẫn ghi khi Vòng 2 miss hoặc rewrite lỗi 429', async () => {
    const engine = new LegalSearchEngine(sampleChunks);
    const recordQuerySpy = vi.fn().mockResolvedValue(null);
    const mockLlm: ILlmProvider = {
      generate: vi.fn(async (prompt: string) => {
        if (prompt.includes('THUẬT NGỮ PHÁP LUẬT')) {
          return { text: 'xe mô tô không đội mũ bảo hiểm' };
        }
        return { text: 'Phạt 400.000 - 600.000 đồng theo [Điểm h Khoản 2 Điều 7 Nghị định 168/2024/NĐ-CP].' };
      }),
    };

    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: recordQuerySpy },
      mockLlm,
      new RegexCitationVerifier()
    );
    const agent = new CivicLawAgent(
      { maxIterations: 3, confidenceThreshold: 0.65 },
      { ragPipeline: rag, llmProvider: mockLlm, searchEngine: engine }
    );

    // 1. Vòng 1 miss -> Vòng 2 trúng -> KHÔNG ghi gap
    const okRes = await agent.process({ query: 'quên mang bảo vệ đầu bị phạt sao?' });
    expect(okRes.isGrounded).toBe(true);
    expect(recordQuerySpy).not.toHaveBeenCalled();

    // 2. Vòng 1 miss + LLM Query Rewrite lỗi 429 -> vẫn phải ghi gap (không bị mất âm thầm!)
    const quotaLlm: ILlmProvider = {
      generate: vi.fn().mockRejectedValue(new Error('Gemini API Error (429): Quota exhausted')),
    };
    const quotaRag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: recordQuerySpy },
      quotaLlm,
      new RegexCitationVerifier()
    );
    const quotaAgent = new CivicLawAgent(
      { maxIterations: 3, confidenceThreshold: 0.65 },
      { ragPipeline: quotaRag, llmProvider: quotaLlm, searchEngine: engine }
    );
    const quotaRes = await quotaAgent.process({ query: 'thủ tục phóng vệ tinh quỹ đạo' });
    expect(quotaRes.fallbackTriggered).toBe(true);
    expect(recordQuerySpy).toHaveBeenCalledTimes(1);

    // 3. Cả 2 vòng đều miss -> ghi đúng 1 lần vào GapRecorder
    recordQuerySpy.mockClear();
    const missLlm: ILlmProvider = {
      generate: vi.fn(async () => ({ text: 'luật hàng không vũ trụ' })),
    };
    const missRag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: recordQuerySpy },
      missLlm,
      new RegexCitationVerifier()
    );
    const missAgent = new CivicLawAgent(
      { maxIterations: 2, confidenceThreshold: 0.65 },
      { ragPipeline: missRag, llmProvider: missLlm, searchEngine: engine }
    );
    const missRes = await missAgent.process({ query: 'thủ tục phóng vệ tinh quỹ đạo' });
    expect(missRes.fallbackTriggered).toBe(true);
    expect(recordQuerySpy).toHaveBeenCalledTimes(1);
  });

  it('Lát 3 (BDD 3): PATCH /api/gaps validate status/id & updateUnresolvedQueryStatus truyền lỗi HTTP ở trình duyệt', async () => {
    const eqMock = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn().mockReturnValue({ eq: eqMock });
    const fromMock = vi.fn().mockReturnValue({ update: updateMock });

    vi.doMock('@/lib/supabase-server', () => ({
      getSupabaseServerClient: () => ({ from: fromMock }),
    }));

    const { PATCH } = await import('../../../admin/app/api/gaps/route.js');

    const badStatusRes = await PATCH(
      new Request('http://localhost:3000/api/gaps', {
        method: 'PATCH',
        body: JSON.stringify({ id: '12', status: 'hacked_status' }),
      })
    );
    expect(badStatusRes.status).toBe(400);

    const badIdRes = await PATCH(
      new Request('http://localhost:3000/api/gaps', {
        method: 'PATCH',
        body: JSON.stringify({ id: 'bad id with spaces!', status: 'resolved' }),
      })
    );
    expect(badIdRes.status).toBe(400);

    const uuidRes = await PATCH(
      new Request('http://localhost:3000/api/gaps', {
        method: 'PATCH',
        body: JSON.stringify({ id: '550e8400-e29b-41d4-a716-446655440000', status: 'resolved' }),
      })
    );
    expect(uuidRes.status).toBe(200);
    expect(eqMock).toHaveBeenCalledWith('id', '550e8400-e29b-41d4-a716-446655440000');

    const numRes = await PATCH(
      new Request('http://localhost:3000/api/gaps', {
        method: 'PATCH',
        body: JSON.stringify({ id: '42', status: 'ignored' }),
      })
    );
    expect(numRes.status).toBe(200);
    expect(eqMock).toHaveBeenCalledWith('id', 42);

    // Client updateUnresolvedQueryStatus trong browser gặp HTTP 400 -> không trả success: true
    vi.stubGlobal('window', {});
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ error: 'Trạng thái không hợp lệ' }),
    });
    const clientErr = await updateUnresolvedQueryStatus('42', 'resolved');
    expect(clientErr.success).toBe(false);
    expect(clientErr.errorMessage).toContain('Trạng thái không hợp lệ');
  });
});
