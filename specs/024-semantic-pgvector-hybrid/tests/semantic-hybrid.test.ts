import { describe, it, expect, vi } from 'vitest';
import http from 'node:http';
import { Readable } from 'node:stream';
import {
  GeminiEmbeddingProvider,
  l2Normalize,
} from '../../../src/rag/gemini-embedding-provider.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { HybridLegalRetriever, IVectorLegalSearcher } from '../../../src/search/hybrid-retriever.js';
import { SearchController } from '../../../src/api/controllers/search-controller.js';
import { HealthController } from '../../../src/api/controllers/health-controller.js';
import { EvalRunner } from '../../../src/eval/eval-runner.js';
import { LegalChunk } from '../../../src/ingestion/types.js';

const MOCK_CHUNKS: LegalChunk[] = [
  {
    id: '45_2019_QH14_D35',
    docNumber: '45/2019/QH14',
    domain: 'LABOR',
    article: 'Điều 35',
    fullReference: 'Điều 35 Bộ luật Lao động 2019',
    content: 'Người lao động có quyền đơn phương chấm dứt hợp đồng lao động nhưng phải báo trước cho người sử dụng lao động.',
    keywords: ['đơn phương chấm dứt', 'hợp đồng lao động', 'báo trước'],
  },
  {
    id: '168_2024_ND-CP_D7',
    docNumber: '168/2024/NĐ-CP',
    domain: 'TRAFFIC',
    article: 'Điều 7',
    fullReference: 'Điểm đ Khoản 3 Điều 7 Nghị định 168/2024/NĐ-CP',
    content: 'Phạt tiền người điều khiển xe mô tô không chấp hành hiệu lệnh của đèn tín hiệu giao thông.',
    keywords: ['xe mô tô', 'đèn tín hiệu giao thông'],
  },
];

describe('Spec 024: Semantic pgvector & Hybrid RRF Retrieval', () => {
  it('t1: GeminiEmbeddingProvider tạo vector L2-normalized 768d, dùng cache query và hỗ trợ batchEmbedContents', async () => {
    const rawVec = new Array(768).fill(0).map((_, idx) => (idx === 0 ? 3 : idx === 1 ? 4 : 0));
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes(':embedContent')) {
        return new Response(JSON.stringify({ embedding: { values: rawVec } }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ embeddings: [{ values: rawVec }, { values: rawVec }] }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const provider = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      fetchFn: fetchMock,
      maxRetries: 0,
    });

    const v1 = await provider.embedQuery('bị cho nghỉ việc ngang');
    const v2 = await provider.embedQuery('BỊ CHO NGHỈ VIỆC NGANG');
    expect(v1.length).toBe(768);
    expect(v1[0]).toBeCloseTo(0.6, 5);
    expect(v1[1]).toBeCloseTo(0.8, 5);
    expect(v2).toEqual(v1);
    expect(provider.getStats().cacheHits).toBe(1);
    expect(provider.getStats().apiCalls).toBe(1);

    const docs = await provider.embedDocuments([
      { text: 'Điều 35 BLLĐ 2019', title: 'Điều 35' },
      { text: 'Điều 7 NĐ 168/2024' },
    ]);
    expect(docs).toHaveLength(2);
    expect(l2Normalize([3, 4])).toEqual([0.6, 0.8]);
  });

  it('t2a: HybridLegalRetriever cứu truy vấn đồng nghĩa (Lexical trượt nhưng pgvector cosine cao >= 0.70)', async () => {
    const engine = new LegalSearchEngine(MOCK_CHUNKS);
    const mockEmbedder = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      fetchFn: vi.fn(async () =>
        new Response(JSON.stringify({ embedding: { values: [1, 0, 0] } }), { status: 200 })
      ) as unknown as typeof fetch,
    });
    const mockVectorSearcher: IVectorLegalSearcher = {
      async search() {
        return [{ chunk: MOCK_CHUNKS[0], similarity: 0.82 }];
      },
    };

    const retriever = new HybridLegalRetriever(engine, mockVectorSearcher, mockEmbedder);
    // Câu nói hoàn toàn khác từ khóa mặt chữ trong MOCK_CHUNKS[0]
    const res = await retriever.search('tự ý nghỉ ngang công ty');

    expect(res.retrievalMode).toBe('hybrid_pgvector');
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0].chunk.id).toBe('45_2019_QH14_D35');
    expect(res.topScore).toBeGreaterThanOrEqual(0.65);
  });

  it('t2b: Câu hỏi Out-of-Scope có cosine thấp (< 0.58) vẫn bị lọc sạch, topScore < 0.65', async () => {
    const engine = new LegalSearchEngine(MOCK_CHUNKS);
    const mockEmbedder = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      fetchFn: vi.fn(async () =>
        new Response(JSON.stringify({ embedding: { values: [0, 1, 0] } }), { status: 200 })
      ) as unknown as typeof fetch,
    });
    const mockVectorSearcher: IVectorLegalSearcher = {
      async search() {
        return [{ chunk: MOCK_CHUNKS[0], similarity: 0.49 }];
      },
    };

    const retriever = new HybridLegalRetriever(engine, mockVectorSearcher, mockEmbedder);
    const res = await retriever.search('thủ tục phóng vệ tinh quỹ đạo');

    expect(res.topScore).toBeLessThan(0.65);
    expect(res.results).toHaveLength(0);
  });

  it('t2c: Graceful Fallback về Lexical khi Gemini Embedding hoặc Supabase lỗi', async () => {
    const engine = new LegalSearchEngine(MOCK_CHUNKS);
    const brokenEmbedder = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      maxRetries: 0,
      fetchFn: vi.fn(async () => new Response('Quota 429', { status: 429 })) as unknown as typeof fetch,
    });
    const mockVectorSearcher: IVectorLegalSearcher = {
      async search() {
        throw new Error('Supabase unreachable');
      },
    };

    const retriever = new HybridLegalRetriever(engine, mockVectorSearcher, brokenEmbedder);
    const res = await retriever.search('xe mo to den tin hieu giao thong');

    expect(res.retrievalMode).toBe('lexical_fallback');
    expect(res.topScore).toBeGreaterThanOrEqual(0.65);
    expect(res.results[0].chunk.id).toBe('168_2024_ND-CP_D7');
  });

  it('t4: SearchController & HealthController xuất retrievalMode hybrid_pgvector và embeddedChunkCount', async () => {
    const engine = new LegalSearchEngine(MOCK_CHUNKS);
    const mockEmbedder = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      fetchFn: vi.fn(async () =>
        new Response(JSON.stringify({ embedding: { values: [1, 0, 0] } }), { status: 200 })
      ) as unknown as typeof fetch,
    });
    const mockVectorSearcher: IVectorLegalSearcher = {
      async search() {
        return [{ chunk: MOCK_CHUNKS[0], similarity: 0.85 }];
      },
    };
    const retriever = new HybridLegalRetriever(engine, mockVectorSearcher, mockEmbedder);
    const searchController = new SearchController(engine, undefined, undefined, retriever);

    const req = Readable.from([JSON.stringify({ query: 'tự ý nghỉ ngang công ty', mode: 'citizen' })]) as unknown as http.IncomingMessage;
    let searchPayload = '';
    const searchRes = {
      writeHead: () => {},
      end: (b: string) => {
        searchPayload = b;
      },
    } as unknown as http.ServerResponse;

    await searchController.handleSearch(req, searchRes);
    const searchJson = JSON.parse(searchPayload);
    expect(searchJson.success).toBe(true);
    expect(searchJson.data.isFound).toBe(true);
    expect(searchJson.data.retrievalMode).toBe('hybrid_pgvector');

    const healthController = new HealthController(undefined, {
      chunkCount: 6568,
      embeddedChunkCount: 6568,
    });
    let healthPayload = '';
    const healthRes = {
      writeHead: () => {},
      end: (b: string) => {
        healthPayload = b;
      },
    } as unknown as http.ServerResponse;
    await healthController.handleHealth({} as http.IncomingMessage, healthRes);
    const healthJson = JSON.parse(healthPayload);
    expect(healthJson.database.chunkCount).toBe(6568);
    expect(healthJson.database.embeddedChunkCount).toBe(6568);
  });

  it('t4b: GeminiEmbeddingProvider fail-fast ngay lập tức (không retry sleep) khi chạm Daily Free Tier Quota', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 429,
            message: 'Embed content requests per day limit exceeded on Free Tier.',
            details: [{ quotaId: 'EmbedContentRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
        }),
        { status: 429 }
      )
    ) as unknown as typeof fetch;

    const provider = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      maxRetries: 5,
      retryBaseDelayMs: 5000,
      fetchFn: fetchMock,
    });

    await expect(provider.embedQuery('vượt đèn đỏ')).rejects.toThrow(/requests per day/i);
    // Phải fail ngay ở lần gọi đầu tiên (1 lần, không chờ retry)
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Lần gọi kế tiếp bị ngắt ngay bởi daily cooldown (0ms, không gọi fetch thêm)
    await expect(provider.embedQuery('lương thử việc')).rejects.toThrow(/giới hạn Free Tier/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('t5: consensusBonus không tự ý đẩy kết quả yếu cả 2 nhánh vượt ngưỡng 0.65 & SearchController chặn QUERY_TOO_SHORT / clamp limit', async () => {
    const engine = new LegalSearchEngine(MOCK_CHUNKS);
    const mockEmbedder = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      fetchFn: vi.fn(async () =>
        new Response(JSON.stringify({ embedding: { values: [1, 0, 0] } }), { status: 200 })
      ) as unknown as typeof fetch,
    });
    const weakVectorSearcher: IVectorLegalSearcher = {
      async search(_q, opts) {
        expect(opts?.limit).toBeLessThanOrEqual(200);
        return [{ chunk: MOCK_CHUNKS[1], similarity: 0.61 }];
      },
    };
    const retriever = new HybridLegalRetriever(engine, weakVectorSearcher, mockEmbedder);

    // Truy vấn chỉ trùng vài từ đơn yếu + vector yếu (0.61 < 0.70) => topScore phải giữ < 0.65
    const weakRes = await retriever.search('thủ tục kiểm định xe mô tô giả định ngoài luật');
    expect(weakRes.topScore).toBeLessThan(0.65);

    // SearchController kiểm tra query quá ngắn ("ab") => QUERY_TOO_SHORT và KHÔNG ghi gap
    const searchController = new SearchController(engine, undefined, undefined, retriever);
    const shortReq = Readable.from([JSON.stringify({ query: 'ab', mode: 'citizen', limit: 99999 })]) as unknown as http.IncomingMessage;
    let shortPayload = '';
    const shortRes = {
      writeHead: () => {},
      end: (b: string) => {
        shortPayload = b;
      },
    } as unknown as http.ServerResponse;

    await searchController.handleSearch(shortReq, shortRes);
    const shortJson = JSON.parse(shortPayload);
    expect(shortJson.data.isFound).toBe(false);
    expect(shortJson.data.loggedToKnowledgeGap).toBe(false);
    expect(shortJson.data.message).toContain('cụ thể hơn');
    expect(engine.getGapQueue().getAll()).toHaveLength(0);
  });

  it('t6: EvalRunner hỗ trợ chấm điểm semanticRetrieval cho bộ câu hỏi đồng nghĩa', async () => {
    const engine = new LegalSearchEngine(MOCK_CHUNKS);
    const mockEmbedder = new GeminiEmbeddingProvider({
      apiKey: 'test-key',
      fetchFn: vi.fn(async () =>
        new Response(JSON.stringify({ embedding: { values: [1, 0, 0] } }), { status: 200 })
      ) as unknown as typeof fetch,
    });
    const mockVectorSearcher: IVectorLegalSearcher = {
      async search() {
        return [{ chunk: MOCK_CHUNKS[0], similarity: 0.88 }];
      },
    };
    const hybridRetriever = new HybridLegalRetriever(engine, mockVectorSearcher, mockEmbedder);
    const runner = new EvalRunner({ searchEngine: engine, hybridRetriever });

    const report = await runner.run({
      retrievalCases: [
        {
          id: 'ret-1',
          query: 'xe mo to den tin hieu giao thong',
          expectedDocNumbers: ['168/2024/NĐ-CP'],
          expectedArticleHints: ['Điều 7'],
        },
      ],
      contractCases: [],
      includeSemantic: true,
      synonymCases: [
        {
          id: 'sem-1',
          query: 'tự ý nghỉ ngang công ty',
          expectedDocNumbers: ['45/2019/QH14'],
          expectedArticleHints: ['Điều 35'],
        },
      ],
    });

    expect(report.semanticRetrieval).toBeDefined();
    expect(report.semanticRetrieval?.recallAtK).toBe(1);
    expect(report.semanticRetrieval?.mrr).toBe(1);
  });
});
