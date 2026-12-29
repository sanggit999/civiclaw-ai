import { describe, it, expect, vi } from 'vitest';
import { InMemoryCacheStore } from '../../../src/cache/in-memory-cache-store.js';
import {
  UpstashRedisCacheStore,
  createCacheStoreFromEnv,
} from '../../../src/cache/upstash-redis-cache-store.js';
import { buildRagAnswerCacheKey } from '../../../src/cache/cache-key.js';
import { GroundedRagPipeline } from '../../../src/rag/pipeline.js';
import { GeminiEmbeddingProvider } from '../../../src/rag/gemini-embedding-provider.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DefaultContractPolicyProvider } from '../../../src/contract/policy-provider.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { ILegalRetriever, IGapRecorder, ILlmProvider } from '../../../src/rag/types.js';

const SAMPLE_CHUNK: LegalChunk = {
  id: 'chunk-traffic-1',
  docNumber: '168/2024/NĐ-CP',
  domain: 'TRAFFIC',
  article: 'Điều 7',
  clause: 'Khoản 7',
  point: 'Điểm b',
  fullReference: 'Điểm b Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP',
  content: 'Phạt tiền từ 4.000.000 đồng đến 6.000.000 đồng đối với người điều khiển xe mô tô, xe gắn máy không chấp hành hiệu lệnh của đèn tín hiệu giao thông.',
  keywords: ['vượt đèn đỏ', 'xe máy'],
};

function createMocks(overrides?: {
  topScore?: number;
  llmText?: string;
  llmError?: Error;
}) {
  const retriever: ILegalRetriever = {
    search: vi.fn(async () => ({
      topScore: overrides?.topScore ?? 0.92,
      results: [{ chunk: SAMPLE_CHUNK, score: overrides?.topScore ?? 0.92 }],
    })),
  };
  const gapRecorder: IGapRecorder = {
    storageTarget: 'in_memory_gap_queue',
    recordQuery: vi.fn(async () => null),
  };
  const llmProvider: ILlmProvider = {
    generate: vi.fn(async () => {
      if (overrides?.llmError) throw overrides.llmError;
      return {
        text:
          overrides?.llmText ??
          `Căn cứ ${SAMPLE_CHUNK.fullReference}, hành vi vượt đèn đỏ xe máy bị phạt tiền từ 4.000.000 đồng đến 6.000.000 đồng.`,
      };
    }),
  };
  return { retriever, gapRecorder, llmProvider };
}

describe('Spec 030: Redis RAG Cache', () => {
  describe('Slice 1: Happy Path & Isolation', () => {
    it('Happy Path: caches verified stateless RAG answer and serves 2nd identical/whitespace-variant query with 0 retriever/LLM calls', async () => {
      const cacheStore = new InMemoryCacheStore();
      const { retriever, gapRecorder, llmProvider } = createMocks();
      const pipeline = new GroundedRagPipeline(
        retriever,
        gapRecorder,
        llmProvider,
        new RegexCitationVerifier(),
        undefined,
        cacheStore
      );

      const res1 = await pipeline.query({
        query: 'vượt đèn đỏ xe máy phạt bao nhiêu',
        domain: 'TRAFFIC',
      });
      expect(res1.isGrounded).toBe(true);
      expect(res1.fromCache).toBeUndefined();
      expect(retriever.search).toHaveBeenCalledTimes(1);
      expect(llmProvider.generate).toHaveBeenCalledTimes(1);

      const res2 = await pipeline.query({
        query: '  Vượt   Đèn Đỏ  Xe Máy   Phạt Bao Nhiêu  ',
        domain: 'TRAFFIC',
      });
      expect(res2.fromCache).toBe(true);
      expect(res2.answer).toBe(res1.answer);
      expect(res2.isGrounded).toBe(true);
      expect(retriever.search).toHaveBeenCalledTimes(1);
      expect(llmProvider.generate).toHaveBeenCalledTimes(1);
    });

    it('Isolation: never caches or reads cache when query has history, persona, unverified citations, or degradedMode', async () => {
      const cacheStore = new InMemoryCacheStore();
      const { retriever, gapRecorder, llmProvider } = createMocks();
      const pipeline = new GroundedRagPipeline(
        retriever,
        gapRecorder,
        llmProvider,
        new RegexCitationVerifier(),
        undefined,
        cacheStore
      );

      // 1. Conversational query with history must bypass cache
      await pipeline.query({
        query: 'vượt đèn đỏ xe máy phạt bao nhiêu',
        domain: 'TRAFFIC',
        history: [{ role: 'user', content: 'Tôi ở TP.HCM' }],
      });
      await pipeline.query({
        query: 'vượt đèn đỏ xe máy phạt bao nhiêu',
        domain: 'TRAFFIC',
        history: [{ role: 'user', content: 'Tôi ở TP.HCM' }],
      });
      expect(retriever.search).toHaveBeenCalledTimes(2);
      expect(llmProvider.generate).toHaveBeenCalledTimes(2);

      // 2. Unverified citation (isGrounded: false) must not be cached
      const badMocks = createMocks({
        llmText: 'Căn cứ Điều 999 Luật Bịa 2099, phạt 100 triệu.',
      });
      const badPipeline = new GroundedRagPipeline(
        badMocks.retriever,
        badMocks.gapRecorder,
        badMocks.llmProvider,
        new RegexCitationVerifier(),
        undefined,
        cacheStore
      );
      const unverifiedRes = await badPipeline.query({
        query: 'câu hỏi ảo giác',
      });
      expect(unverifiedRes.isGrounded).toBe(false);

      const secondUnverified = await badPipeline.query({
        query: 'câu hỏi ảo giác',
      });
      expect(secondUnverified.fromCache).toBeUndefined();
      expect(badMocks.llmProvider.generate).toHaveBeenCalledTimes(2);

      // 3. Degraded mode (LLM error -> extractive fallback) must not be cached
      const degradedMocks = createMocks({
        llmError: new Error('Gemini 429'),
      });
      const degradedPipeline = new GroundedRagPipeline(
        degradedMocks.retriever,
        degradedMocks.gapRecorder,
        degradedMocks.llmProvider,
        new RegexCitationVerifier(),
        undefined,
        cacheStore
      );
      const deg1 = await degradedPipeline.query({ query: 'câu hỏi degraded' });
      expect(deg1.degradedMode).toBe(true);
      const deg2 = await degradedPipeline.query({ query: 'câu hỏi degraded' });
      expect(deg2.fromCache).toBeUndefined();
      expect(degradedMocks.retriever.search).toHaveBeenCalledTimes(2);
    });
  });

  describe('Slice 2: Upstash, Resilience & Config', () => {
    it('Upstash: sends Authorization Bearer and executes GET/SETEX/DEL via native fetch', async () => {
      const calls: Array<{ url: string; init: RequestInit }> = [];
      const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(url);
        calls.push({ url: urlStr, init: init ?? {} });
        const body = JSON.parse(String(init?.body ?? '[]'));
        if (body[0] === 'GET') {
          return new Response(JSON.stringify({ result: JSON.stringify({ ok: true }) }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
      }) as unknown as typeof fetch;

      const store = new UpstashRedisCacheStore({
        url: 'https://example.upstash.io/',
        token: 'test-token-123',
        timeoutMs: 1000,
        fetchFn: mockFetch,
      });

      expect(store.isReady()).toBe(true);
      await store.set('civiclaw:test', { ok: true }, 60);
      const val = await store.get<{ ok: boolean }>('civiclaw:test');
      await store.del('civiclaw:test');

      expect(val).toEqual({ ok: true });
      expect(calls).toHaveLength(3);
      expect(calls[0].url).toBe('https://example.upstash.io');
      expect((calls[0].init.headers as Record<string, string>)['Authorization']).toBe(
        'Bearer test-token-123'
      );
      expect(JSON.parse(String(calls[0].init.body))).toEqual([
        'SETEX',
        'civiclaw:test',
        60,
        JSON.stringify({ ok: true }),
      ]);
      expect(JSON.parse(String(calls[1].init.body))).toEqual(['GET', 'civiclaw:test']);
      expect(JSON.parse(String(calls[2].init.body))).toEqual(['DEL', 'civiclaw:test']);
    });

    it('Resilience: Fail-Open on HTTP 500, network errors, and timeouts without throwing', async () => {
      const errorFetch = vi.fn(async () => new Response('Internal Server Error', { status: 500 })) as unknown as typeof fetch;
      const store500 = new UpstashRedisCacheStore({
        url: 'https://example.upstash.io',
        token: 'secret',
        fetchFn: errorFetch,
      });

      await expect(store500.get('k1')).resolves.toBeNull();
      await expect(store500.set('k1', { a: 1 }, 10)).resolves.toBeUndefined();
      await expect(store500.del('k1')).resolves.toBeUndefined();

      const timeoutFetch = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      }) as unknown as typeof fetch;

      const storeTimeout = new UpstashRedisCacheStore({
        url: 'https://example.upstash.io',
        token: 'secret',
        timeoutMs: 15,
        fetchFn: timeoutFetch,
      });

      await expect(storeTimeout.get('k2')).resolves.toBeNull();
    });

    it('Config: invalidates cache when corpusVersion changes and falls back to InMemoryCacheStore when env vars missing', async () => {
      const k1 = buildRagAnswerCacheKey('vượt đèn đỏ', 'TRAFFIC', { corpusVersion: 'v1' });
      const k2 = buildRagAnswerCacheKey('vượt đèn đỏ', 'TRAFFIC', { corpusVersion: 'v2' });
      expect(k1).not.toBe(k2);

      const fallbackStore = createCacheStoreFromEnv(undefined, {});
      expect(fallbackStore).toBeInstanceOf(InMemoryCacheStore);

      const upstashStore = createCacheStoreFromEnv(undefined, {
        UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
        UPSTASH_REDIS_REST_TOKEN: 'tok',
      });
      expect(upstashStore).toBeInstanceOf(UpstashRedisCacheStore);
    });
  });

  describe('Slice 3: Embedding & MCP search_legal_db Cache Integration', () => {
    it('caches normalized 768d query embeddings across provider restarts via ICacheStore', async () => {
      const cacheStore = new InMemoryCacheStore();
      const mockVector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 3 : i === 1 ? 4 : 0));

      const fetch1 = vi.fn(async () =>
        new Response(JSON.stringify({ embedding: { values: mockVector } }), { status: 200 })
      ) as unknown as typeof fetch;

      const provider1 = new GeminiEmbeddingProvider({
        apiKey: 'test-key',
        fetchFn: fetch1,
        cacheStore,
      });

      const vec1 = await provider1.embedQuery('vượt đèn đỏ xe máy');
      expect(vec1).toHaveLength(768);
      expect(fetch1).toHaveBeenCalledTimes(1);

      // Simulate Gateway restart with a fresh provider instance sharing the same cacheStore
      const fetch2 = vi.fn(async () => {
        throw new Error('Should not call Gemini API on cache hit');
      }) as unknown as typeof fetch;

      const provider2 = new GeminiEmbeddingProvider({
        apiKey: 'test-key',
        fetchFn: fetch2,
        cacheStore,
      });

      const vec2 = await provider2.embedQuery('  Vượt   Đèn Đỏ  Xe Máy ');
      expect(vec2).toEqual(vec1);
      expect(fetch2).not.toHaveBeenCalled();
    });

    it('caches search_legal_db chunks in CivicLawMcpHandler without re-running searchEngine', async () => {
      const cacheStore = new InMemoryCacheStore();
      const searchEngine = new LegalSearchEngine([SAMPLE_CHUNK], {
        defaultConfidenceThreshold: 0.1,
      });
      const searchSpy = vi.spyOn(searchEngine, 'search');

      const handler = new CivicLawMcpHandler({
        searchEngine,
        policyProvider: new DefaultContractPolicyProvider(),
        cacheStore,
      });

      const res1 = await handler.callTool('search_legal_db', {
        query: 'đèn tín hiệu giao thông xe mô tô',
        domain: 'TRAFFIC',
        limit: 5,
      });
      const data1 = res1.structuredContent as any;
      expect(data1.isFound).toBe(true);
      expect(data1.chunks).toHaveLength(1);
      expect(data1.fromCache).toBeUndefined();
      expect(searchSpy).toHaveBeenCalledTimes(1);

      const res2 = await handler.callTool('search_legal_db', {
        query: '  Đèn   Tín Hiệu Giao Thông Xe Mô Tô ',
        domain: 'TRAFFIC',
        limit: 5,
      });
      const data2 = res2.structuredContent as any;
      expect(data2.isFound).toBe(true);
      expect(data2.fromCache).toBe(true);
      expect(data2.chunks).toEqual(data1.chunks);
      expect(searchSpy).toHaveBeenCalledTimes(1);
    });
  });
});
