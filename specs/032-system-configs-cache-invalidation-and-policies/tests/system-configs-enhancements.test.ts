import { IncomingMessage, ServerResponse } from 'node:http';
import { describe, it, expect, vi } from 'vitest';

const mockUpsert = vi.fn(async () => ({ error: null }));
vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}));
vi.mock('@/lib/supabase-server', () => ({
  getSupabaseServerClient: () => ({
    from: () => ({
      upsert: mockUpsert,
      select: () => ({ order: async () => ({ data: [], error: null }) }),
    }),
  }),
}));

import { PUT as putSystemConfig } from '../../../admin/app/api/configs/route.js';
import { resolveRagCacheConfig } from '../../../src/cache/types.js';
import { InMemoryCacheStore } from '../../../src/cache/in-memory-cache-store.js';
import { GroundedRagPipeline } from '../../../src/rag/pipeline.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DefaultContractPolicyProvider } from '../../../src/contract/policy-provider.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';
import { SearchController } from '../../../src/api/controllers/search-controller.js';
import { LegalChunk } from '../../../src/ingestion/types.js';

const SAMPLE_CHUNK: LegalChunk = {
  id: 'chunk-032-1',
  docNumber: '168/2024/NĐ-CP',
  domain: 'TRAFFIC',
  article: 'Điều 7',
  fullReference: 'Điều 7 Nghị định 168/2024/NĐ-CP',
  content: 'Phạt tiền đối với người điều khiển xe mô tô vượt đèn đỏ.',
  keywords: ['vượt đèn đỏ', 'xe mô tô'],
};

describe('Spec 032: System Configs Cache Invalidation & Policies', () => {
  describe('Slice 1: Cache Invalidation on Hot-Reload', () => {
    it('Cache Invalidation: handleReloadConfig bumps shared corpusVersion so RAG & MCP miss stale cache immediately', async () => {
      const sharedCacheConfig = resolveRagCacheConfig({ corpusVersion: 'v1' });
      const cacheStore = new InMemoryCacheStore(sharedCacheConfig);

      const retriever = {
        search: vi.fn(async () => ({
          topScore: 0.9,
          results: [{ chunk: SAMPLE_CHUNK, score: 0.9 }],
        })),
      };
      const llmProvider = {
        generate: vi.fn(async () => ({
          text: `Căn cứ ${SAMPLE_CHUNK.fullReference}, phạt tiền theo quy định.`,
        })),
      };
      const pipeline = new GroundedRagPipeline(
        retriever,
        { recordQuery: vi.fn(async () => null) },
        llmProvider,
        new RegexCitationVerifier(),
        undefined,
        cacheStore,
        sharedCacheConfig
      );

      const searchEngine = new LegalSearchEngine([SAMPLE_CHUNK], {
        defaultConfidenceThreshold: 0.1,
      });
      const mcpHandler = new CivicLawMcpHandler({
        searchEngine,
        policyProvider: new DefaultContractPolicyProvider(),
        cacheStore,
        cacheConfig: sharedCacheConfig,
      });

      // 1. Populate caches at v1
      const rag1 = await pipeline.query({ query: 'vượt đèn đỏ', domain: 'TRAFFIC' });
      expect(rag1.fromCache).toBeUndefined();
      const rag2 = await pipeline.query({ query: 'vượt đèn đỏ', domain: 'TRAFFIC' });
      expect(rag2.fromCache).toBe(true);

      const mcp1 = await mcpHandler.callTool('search_legal_db', {
        query: 'xe mô tô vượt đèn đỏ',
        domain: 'TRAFFIC',
      });
      expect((mcp1.structuredContent as any).fromCache).toBeUndefined();
      const mcp2 = await mcpHandler.callTool('search_legal_db', {
        query: 'xe mô tô vượt đèn đỏ',
        domain: 'TRAFFIC',
      });
      expect((mcp2.structuredContent as any).fromCache).toBe(true);

      // 2. Trigger SearchController.handleReloadConfig()
      const mockSupabase = {
        from: () => ({
          select: async () => ({
            data: [{ key: 'confidence_threshold', value: 0.55 }],
            error: null,
          }),
        }),
      };
      const controller = new SearchController(
        searchEngine,
        mockSupabase,
        undefined,
        undefined,
        undefined,
        sharedCacheConfig
      );

      let reloadJson = '';
      await controller.handleReloadConfig(
        { headers: {} } as unknown as IncomingMessage,
        {
          writeHead: vi.fn(),
          end: vi.fn((body: string) => {
            reloadJson = body;
          }),
        } as unknown as ServerResponse
      );

      const parsed = JSON.parse(reloadJson);
      expect(parsed.success).toBe(true);
      expect(sharedCacheConfig.corpusVersion).not.toBe('v1');
      expect(parsed.data.cacheCorpusVersion).toBe(sharedCacheConfig.corpusVersion);

      // 3. Subsequent queries must miss the old v1 cache
      const rag3 = await pipeline.query({ query: 'vượt đèn đỏ', domain: 'TRAFFIC' });
      expect(rag3.fromCache).toBeUndefined();
      expect(retriever.search).toHaveBeenCalledTimes(2);

      const mcp3 = await mcpHandler.callTool('search_legal_db', {
        query: 'xe mô tô vượt đèn đỏ',
        domain: 'TRAFFIC',
      });
      expect((mcp3.structuredContent as any).fromCache).toBeUndefined();
    });
  });

  describe('Slice 2: Single Reload & Policies/Persona Validation', () => {
    it('supports skipReload in PUT /api/configs so batch saves trigger reload-config only once', async () => {
      const origFetch = globalThis.fetch;
      const reloadFetch = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as unknown as typeof fetch;
      globalThis.fetch = reloadFetch;

      try {
        const resSkip = await putSystemConfig(
          new Request('http://localhost/api/configs', {
            method: 'PUT',
            body: JSON.stringify({
              key: 'confidence_threshold',
              value: 0.65,
              skipReload: true,
            }),
          })
        );
        expect(resSkip.status).toBe(200);
        expect(reloadFetch).not.toHaveBeenCalled();

        const resReload = await putSystemConfig(
          new Request('http://localhost/api/configs', {
            method: 'PUT',
            body: JSON.stringify({
              key: 'min_query_length',
              value: 3,
              skipReload: false,
            }),
          })
        );
        expect(resReload.status).toBe(200);
        expect(reloadFetch).toHaveBeenCalledTimes(1);
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    it('validates chat_persona and contract_policy_* entries strictly (400 on invalid, 200 on valid)', async () => {
      const origFetch = globalThis.fetch;
      globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;

      try {
        const badPersona = await putSystemConfig(
          new Request('http://localhost/api/configs', {
            method: 'PUT',
            body: JSON.stringify({
              key: 'chat_persona',
              value: { assistantPronoun: '', userPronoun: 'Bạn' },
              skipReload: true,
            }),
          })
        );
        expect(badPersona.status).toBe(400);

        const goodPersona = await putSystemConfig(
          new Request('http://localhost/api/configs', {
            method: 'PUT',
            body: JSON.stringify({
              key: 'chat_persona',
              value: { assistantPronoun: 'Mình', userPronoun: 'Bạn' },
              skipReload: true,
            }),
          })
        );
        expect(goodPersona.status).toBe(200);

        const badPolicy = await putSystemConfig(
          new Request('http://localhost/api/configs', {
            method: 'PUT',
            body: JSON.stringify({
              key: 'contract_policy_labor',
              value: { title: 'Labor', limits: [{ metric: 'probation_days', threshold: -5 }] },
              skipReload: true,
            }),
          })
        );
        expect(badPolicy.status).toBe(400);

        const goodPolicy = await putSystemConfig(
          new Request('http://localhost/api/configs', {
            method: 'PUT',
            body: JSON.stringify({
              key: 'contract_policy_labor',
              value: {
                category: 'labor',
                title: 'Chính sách Lao động',
                limits: [{ metric: 'probation_days', threshold: 60 }],
                prohibitions: [],
                mandatoryClauses: [],
              },
              skipReload: true,
            }),
          })
        );
        expect(goodPolicy.status).toBe(200);
      } finally {
        globalThis.fetch = origFetch;
      }
    });
  });
});
