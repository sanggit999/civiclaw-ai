import { IncomingMessage, ServerResponse } from 'node:http';
import { describe, it, expect, vi } from 'vitest';
import { ContractAuditorAgent } from '../../../src/contract/contract-auditor-agent.js';
import { HealthController } from '../../../src/api/controllers/health-controller.js';
import { EvalRunner } from '../../../src/eval/eval-runner.js';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';
import { GeminiLlmProvider } from '../../../src/rag/gemini-llm-provider.js';
import {
  GroundedRagPipeline,
  createRetrieverFromSearchEngine,
} from '../../../src/rag/pipeline.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';

const testChunks: LegalChunk[] = [
  {
    id: 'eval-c1',
    docNumber: '168/2024/NĐ-CP',
    domain: 'TRAFFIC',
    article: 'Điều 7',
    content: 'Phạt tiền người điều khiển xe mô tô không chấp hành hiệu lệnh của đèn tín hiệu giao thông.',
    fullReference: 'Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP',
    keywords: ['xe mô tô', 'không chấp hành hiệu lệnh', 'đèn tín hiệu giao thông'],
  },
  {
    id: 'eval-c2',
    docNumber: '45/2019/QH14',
    domain: 'LABOR',
    article: 'Điều 25',
    content: 'Thời gian thử việc do hai bên thỏa thuận căn cứ tính chất công việc nhưng không quá 60 ngày đối với công việc cần trình độ cao đẳng trở lên.',
    fullReference: 'Điều 25 Bộ luật Lao động 2019',
    keywords: ['thời gian thử việc', 'không quá 60 ngày'],
  },
];

describe('Spec 019 - Golden Eval Harness & Runtime LLM Circuit Breaker', () => {
  it('Lát 1a (BDD 1): EvalRunner chấm đúng Recall@K, MRR, OOS và Contract Precision/Recall ở chế độ Offline', async () => {
    const engine = new LegalSearchEngine(testChunks);
    const runner = new EvalRunner({
      searchEngine: engine,
      contractAuditor: new ContractAuditorAgent(),
    });

    const report = await runner.run({
      retrievalCases: [
        {
          id: 'r1',
          query: 'xe mo to khong chap hanh hieu lenh cua den tin hieu giao thong',
          domain: 'TRAFFIC',
          expectedDocNumbers: ['168/2024/NĐ-CP'],
          expectedArticleHints: ['Điều 7'],
        },
        {
          id: 'r2',
          query: 'thoi gian thu viec',
          domain: 'LABOR',
          expectedDocNumbers: ['45/2019/QH14'],
          expectedArticleHints: ['Điều 25'],
        },
        {
          id: 'r-oos',
          query: 'thủ tục phóng vệ tinh quỹ đạo',
          expectNoMatch: true,
        },
      ],
      contractCases: [
        {
          id: 'c1',
          category: 'labor',
          clauseText: 'Dieu 1: Thoi gian thu viec 90 ngay va luong 70%.',
          expectedRiskLevel: 'RED_ILLEGAL',
          expectedCitationIncludes: 'Điều 25',
        },
        {
          id: 'c2',
          category: 'civil_loan',
          clauseText:
            'Dieu 2: Neu cham tra no, Ben cho vay co quyen tu y thu hoi va siet no tai san ma khong can khoi kien.',
          expectedRiskLevel: 'RED_ILLEGAL',
          expectedCitationIncludes: 'Điều 299',
        },
        {
          id: 'c3',
          category: 'rental',
          clauseText:
            'Dieu 3: Neu Ben B cham tra tien thue qua thoi han 05 ngay, Ben A co quyen nhac nho bang van ban.',
          expectedRiskLevel: 'GREEN_SAFE',
        },
      ],
    });

    expect(report.mode).toBe('OFFLINE');
    expect(report.retrieval.recallAtK).toBe(1);
    expect(report.retrieval.mrr).toBe(1);
    expect(report.retrieval.outOfScopePassRate).toBe(1);
    expect(report.contractAudit.precision).toBe(1);
    expect(report.contractAudit.recall).toBe(1);
    expect(report.contractAudit.exactAccuracy).toBe(1);
    expect(report.passedThresholds).toBe(true);
    expect(engine.getGapQueue().getStats().total).toBe(0); // Eval OOS không làm bẩn hàng đợi Knowledge Gaps

    // Chống trùng tiền tố: Điều 70 KHÔNG được tính là khớp hint 'Điều 7'
    const prefixEngine = new LegalSearchEngine([
      {
        id: 'eval-c70',
        docNumber: '36/2024/QH15',
        domain: 'TRAFFIC',
        article: 'Điều 70',
        content: 'Quy định về trạm thu phí và điều hành giao thông thông minh.',
        fullReference: 'Điều 70 Luật Trật tự, an toàn giao thông đường bộ 2024',
        keywords: ['trạm thu phí'],
      },
    ]);
    const prefixReport = await new EvalRunner({
      searchEngine: prefixEngine,
      contractAuditor: new ContractAuditorAgent(),
    }).run({
      retrievalCases: [
        {
          id: 'r-prefix-guard',
          query: 'tram thu phi dieu hanh giao thong',
          domain: 'TRAFFIC',
          expectedDocNumbers: ['36/2024/QH15'],
          expectedArticleHints: ['Điều 7'],
        },
      ],
      contractCases: [],
    });
    expect(prefixReport.retrieval.recallAtK).toBe(0);
    expect(prefixReport.passedThresholds).toBe(false);
  });

  it('Lát 1b (BDD 1): EvalRunner báo thresholdFailures khi dưới ngưỡng & hỗ trợ Live RAG mode có throttleMs', async () => {
    const engine = new LegalSearchEngine(testChunks);
    const mockLlm = {
      generate: vi.fn().mockResolvedValue({
        text: 'Mức phạt áp dụng theo [Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP].',
      }),
    };
    const ragPipeline = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: vi.fn().mockResolvedValue(null) },
      mockLlm,
      new RegexCitationVerifier()
    );
    const ragSpy = vi.spyOn(ragPipeline, 'query');
    const runner = new EvalRunner({ searchEngine: engine, ragPipeline });

    const failReport = await runner.run({
      includeLiveRag: true,
      throttleMs: 0,
      retrievalCases: [
        {
          id: 'r-miss',
          query: 'truy van khong he ton tai trong fixture',
          expectedDocNumbers: ['999/2025/NĐ-CP'],
        },
      ],
      contractCases: [],
    });

    expect(failReport.mode).toBe('LIVE');
    expect(failReport.passedThresholds).toBe(false);
    expect(failReport.thresholdFailures.length).toBeGreaterThan(0);
    expect(failReport.liveRag?.total).toBe(1);
    expect(ragSpy).toHaveBeenCalledWith(expect.objectContaining({ skipGapRecording: true }));
  });

  it('Lát 2a (BDD 2): GeminiLlmProvider Circuit Breaker mở sau threshold lỗi 503/429, fail-fast trong cooldown và hồi phục ở HALF_OPEN', async () => {
    let fakeNow = 10_000;
    let mode: 'fail503' | 'ok' = 'fail503';
    const fetchMock = vi.fn(async () => {
      if (mode === 'fail503') {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Phản hồi theo [Điểm c Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP].' }] } }],
          usageMetadata: { totalTokenCount: 42 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new GeminiLlmProvider({
      apiKey: 'test-key-only',
      modelName: 'gemini-3.5-flash-lite',
      fallbackModel: 'gemini-3.8-flash',
      circuitFailureThreshold: 2,
      circuitCooldownMs: 30_000,
      nowFn: () => fakeNow,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await expect(provider.generate('Test 1')).rejects.toThrow(/503/);
    expect(provider.getCircuitState().state).toBe('CLOSED');

    await expect(provider.generate('Test 2')).rejects.toThrow(/503/);
    expect(provider.getCircuitState().state).toBe('OPEN');
    expect(provider.getCircuitState().consecutiveFailures).toBe(2);

    const callsBeforeOpen = fetchMock.mock.calls.length;
    await expect(provider.generate('Test 3 - OPEN')).rejects.toThrow(/Circuit Breaker OPEN/);
    expect(fetchMock.mock.calls.length).toBe(callsBeforeOpen); // Fail-fast không gọi HTTP

    // Khi OPEN: GroundedRagPipeline tự rơi ngay vào Extractive Fallback mà không gọi LLM HTTP
    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(new LegalSearchEngine(testChunks)),
      { recordQuery: vi.fn().mockResolvedValue(null) },
      provider,
      new RegexCitationVerifier()
    );
    const ragDuringOpen = await rag.query({ query: 'xe mo to khong chap hanh hieu lenh cua den tin hieu giao thong' });
    expect(ragDuringOpen.degradedMode).toBe(true);
    expect(ragDuringOpen.isGrounded).toBe(true);
    expect(fetchMock.mock.calls.length).toBe(callsBeforeOpen);

    // Sau khi hết cooldown 30s -> HALF_OPEN -> probe lỗi 503 -> mở lại OPEN thêm 30s mới
    fakeNow += 30_001;
    expect(provider.getCircuitState().state).toBe('HALF_OPEN');
    await expect(provider.generate('Test 3b - Probe Fail Reopen')).rejects.toThrow(/503/);
    expect(provider.getCircuitState().state).toBe('OPEN');
    expect(provider.getCircuitState().remainingCooldownMs).toBe(30_000);

    // Hết cooldown lần 2 -> HALF_OPEN -> probe thành công -> CLOSED
    fakeNow += 30_001;
    expect(provider.getCircuitState().state).toBe('HALF_OPEN');
    mode = 'ok';
    const okRes = await provider.generate('Test 4 - Probe OK');
    expect(okRes.text).toContain('168/2024/NĐ-CP');
    expect(provider.getCircuitState().state).toBe('CLOSED');
    expect(provider.getCircuitState().consecutiveFailures).toBe(0);
  });

  it('Lát 2d (BDD 2): Lỗi Timeout (AbortError) kích hoạt Circuit Breaker sau threshold', async () => {
    let fakeNow = 50_000;
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    const fetchMock = vi.fn().mockRejectedValue(abortErr);

    const provider = new GeminiLlmProvider({
      apiKey: 'test-key-only',
      modelName: 'gemini-3.5-flash-lite',
      circuitFailureThreshold: 2,
      circuitCooldownMs: 30_000,
      nowFn: () => fakeNow,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await expect(provider.generate('Timeout 1')).rejects.toThrow(/Timeout/);
    await expect(provider.generate('Timeout 2')).rejects.toThrow(/Timeout/);
    expect(provider.getCircuitState().state).toBe('OPEN');
    await expect(provider.generate('Blocked during OPEN')).rejects.toThrow(/Circuit Breaker OPEN/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('Lát 2b (BDD 2): Lỗi client 400 Bad Request không làm mở Circuit Breaker', async () => {
    const fetchMock = vi.fn(async () => new Response('Bad Request', { status: 400 }));
    const provider = new GeminiLlmProvider({
      apiKey: 'test-key-only',
      modelName: 'gemini-3.5-flash-lite',
      circuitFailureThreshold: 2,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await expect(provider.generate('Bad prompt 1')).rejects.toThrow(/400/);
    await expect(provider.generate('Bad prompt 2')).rejects.toThrow(/400/);
    expect(provider.getCircuitState().state).toBe('CLOSED');
    expect(provider.getCircuitState().consecutiveFailures).toBe(0);
  });

  it('Lát 2c (BDD 3): HealthController báo đúng model thực tế & circuitState thay vì hardcode gemini-2.5-flash', async () => {
    const controller = new HealthController(undefined, {
      llmConfigured: true,
      chunkCount: 4715,
      getCircuitState: () => ({
        state: 'OPEN',
        consecutiveFailures: 3,
        remainingCooldownMs: 12000,
        modelName: 'gemini-3.5-flash-lite',
        fallbackModel: 'gemini-3.8-flash',
      }),
    });

    let body = '';
    const mockRes = {
      writeHead: () => mockRes,
      setHeader: () => {},
      end: (data: string) => {
        body = data;
      },
    } as unknown as ServerResponse;

    await controller.handleHealth({} as IncomingMessage, mockRes);
    const json = JSON.parse(body);

    expect(json.dependencies.llm).toBe('circuit_open');
    expect(json.database.chunkCount).toBe(4715);
    expect(json.llm.model).toBe('gemini-3.5-flash-lite');
    expect(json.llm.fallbackModel).toBe('gemini-3.8-flash');
    expect(json.llm.circuitState).toBe('OPEN');
    expect(json.llm.consecutiveFailures).toBe(3);
  });
});
