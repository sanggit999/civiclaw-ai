import { describe, it, expect, vi, afterEach } from 'vitest';
import http from 'node:http';
import { ModelRegistry } from '../../../src/rag/model-registry.js';
import { HealthController } from '../../../src/api/controllers/health-controller.js';
import { fetchGatewayHealth } from '../../../admin/lib/api-client';

function createMockFetch(statusByUrl: (url: string) => number) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString();
    const status = statusByUrl(url);
    if (status === 200) {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'OK' }] } }],
          usageMetadata: { totalTokenCount: 10 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(`Error ${status}`, { status });
  }) as unknown as typeof fetch;
}

describe('Spec 023: Role-Based Model Routing (ModelRegistry)', () => {
  it('t1a: Cấp phát đúng model chuyên biệt mặc định cho 4 vai trò khi không override .env', () => {
    const registry = new ModelRegistry({ apiKey: 'test-key', env: {} });

    const router = registry.getCircuitState('ROUTER_REWRITE');
    const synthesis = registry.getCircuitState('RAG_SYNTHESIS');
    const auditor = registry.getCircuitState('CONTRACT_AUDITOR');
    const embedding = registry.getEmbeddingConfig();

    expect(router.modelName).toBe('gemini-3.5-flash-lite');
    expect(router.fallbackModel).toBe('gemini-3.1-flash-lite');

    expect(synthesis.modelName).toBe('gemini-3.8-flash');
    expect(synthesis.fallbackModel).toBe('gemini-3.5-flash');

    expect(auditor.modelName).toBe('gemini-2.5-pro');
    expect(auditor.fallbackModel).toBe('gemini-3.8-flash');

    expect(embedding.modelName).toBe('gemini-embedding-001');
    expect(embedding.dimensions).toBe(768);
    expect(embedding.apiKeyConfigured).toBe(true);
  });

  it('t1b: Tôn trọng cấu hình biến môi trường riêng từng role và kế thừa GEMINI_MODEL cũ cho RAG_SYNTHESIS', () => {
    const registry = new ModelRegistry({
      env: {
        GEMINI_API_KEY: 'env-key',
        GEMINI_MODEL: 'gemini-custom-legacy',
        GEMINI_ROUTER_MODEL: 'gemini-2.5-flash-lite',
        GEMINI_AUDITOR_MODEL: 'gemini-3.1-pro-preview',
        GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
        GEMINI_EMBEDDING_DIMENSIONS: '768',
      },
    });

    expect(registry.getCircuitState('ROUTER_REWRITE').modelName).toBe('gemini-2.5-flash-lite');
    expect(registry.getCircuitState('RAG_SYNTHESIS').modelName).toBe('gemini-custom-legacy');
    expect(registry.getCircuitState('CONTRACT_AUDITOR').modelName).toBe('gemini-3.1-pro-preview');
    expect(registry.getEmbeddingConfig().dimensions).toBe(768);
  });

  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('t1c: Cô lập Circuit Breaker theo role — CONTRACT_AUDITOR OPEN không làm ngắt RAG_SYNTHESIS hay ROUTER_REWRITE', async () => {
    const registry = new ModelRegistry({
      apiKey: 'test-key',
      env: {},
      circuitFailureThreshold: 2,
      circuitCooldownMs: 30000,
      roles: {
        CONTRACT_AUDITOR: {
          modelName: 'gemini-2.5-pro',
          fallbackModel: 'gemini-2.5-pro',
          fetchFn: createMockFetch(() => 503),
        },
        RAG_SYNTHESIS: {
          fetchFn: createMockFetch(() => 200),
        },
        ROUTER_REWRITE: {
          fetchFn: createMockFetch(() => 200),
        },
      },
    });

    const auditor = registry.getProvider('CONTRACT_AUDITOR');
    await expect(auditor.generate('test 1')).rejects.toThrow(/503/);
    await expect(auditor.generate('test 2')).rejects.toThrow(/503/);

    expect(registry.getCircuitState('CONTRACT_AUDITOR').state).toBe('OPEN');
    expect(registry.getCircuitState('RAG_SYNTHESIS').state).toBe('CLOSED');
    expect(registry.getCircuitState('ROUTER_REWRITE').state).toBe('CLOSED');

    const synthesisRes = await registry.getProvider('RAG_SYNTHESIS').generate('Hỏi luật giao thông');
    expect(synthesisRes.text).toBe('OK');
  });

  it('t2: HealthController xuất đầy đủ llm.roles và llm.embedding nhưng vẫn tương thích trường llm cũ', async () => {
    const registry = new ModelRegistry({ apiKey: 'test-key', env: {} });
    const controller = new HealthController(undefined, {
      llmConfigured: true,
      getCircuitState: () => registry.getCircuitState('RAG_SYNTHESIS'),
      getRoleCircuitStates: () => registry.getAllCircuitStates(),
      embeddingModel: registry.getEmbeddingConfig(),
    });

    let statusCode = 0;
    let payload = '';
    const res = {
      writeHead(code: number) {
        statusCode = code;
      },
      end(body: string) {
        payload = body;
      },
    } as unknown as http.ServerResponse;

    await controller.handleHealth({} as http.IncomingMessage, res);

    expect(statusCode).toBe(200);
    const json = JSON.parse(payload);
    expect(json.dependencies.llm).toBe('ready');
    expect(json.llm.model).toBe('gemini-3.8-flash');
    expect(json.llm.roles.ROUTER_REWRITE.modelName).toBe('gemini-3.5-flash-lite');
    expect(json.llm.roles.RAG_SYNTHESIS.modelName).toBe('gemini-3.8-flash');
    expect(json.llm.roles.CONTRACT_AUDITOR.modelName).toBe('gemini-2.5-pro');
    expect(json.llm.embedding.modelName).toBe('gemini-embedding-001');
    expect(json.llm.embedding.dimensions).toBe(768);
  });

  it('t2b: HealthController báo dependencies.llm = degraded khi chỉ một role phụ OPEN', async () => {
    const registry = new ModelRegistry({
      apiKey: 'test-key',
      env: {},
      circuitFailureThreshold: 1,
      roles: {
        CONTRACT_AUDITOR: {
          modelName: 'gemini-2.5-pro',
          fallbackModel: 'gemini-2.5-pro',
          fetchFn: createMockFetch(() => 503),
        },
        RAG_SYNTHESIS: {
          fetchFn: createMockFetch(() => 200),
        },
      },
    });
    await expect(registry.getProvider('CONTRACT_AUDITOR').generate('audit')).rejects.toThrow(/503/);

    const controller = new HealthController(undefined, {
      llmConfigured: true,
      getCircuitState: () => registry.getCircuitState('RAG_SYNTHESIS'),
      getRoleCircuitStates: () => registry.getAllCircuitStates(),
      embeddingModel: registry.getEmbeddingConfig(),
    });

    let payload = '';
    const res = {
      writeHead: () => {},
      end: (body: string) => {
        payload = body;
      },
    } as unknown as http.ServerResponse;
    await controller.handleHealth({} as http.IncomingMessage, res);
    const json = JSON.parse(payload);
    expect(json.dependencies.llm).toBe('degraded');
    expect(json.llm.circuitState).toBe('CLOSED');
    expect(json.llm.roles.CONTRACT_AUDITOR.state).toBe('OPEN');
  });

  it('t2c: fetchGatewayHealth (Admin client) giữ nguyên llm.roles và llm.embedding từ /api/v1/health', async () => {
    const registry = new ModelRegistry({ apiKey: 'test-key', env: {} });
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'ok',
        uptimeSeconds: 42,
        timestamp: '2026-11-30T11:45:00.000Z',
        dependencies: { database: 'healthy', llm: 'degraded' },
        database: { connected: true, chunkCount: 6568 },
        llm: {
          configured: true,
          model: 'gemini-3.8-flash',
          fallbackModel: 'gemini-3.5-flash',
          circuitState: 'CLOSED',
          consecutiveFailures: 0,
          roles: registry.getAllCircuitStates(),
          embedding: registry.getEmbeddingConfig(),
        },
      }),
    }) as unknown as typeof fetch;

    const health = await fetchGatewayHealth();
    expect(health.dependencies?.llm).toBe('degraded');
    expect(health.llm.roles?.ROUTER_REWRITE?.modelName).toBe('gemini-3.5-flash-lite');
    expect(health.llm.roles?.CONTRACT_AUDITOR?.modelName).toBe('gemini-2.5-pro');
    expect(health.llm.embedding?.modelName).toBe('gemini-embedding-001');
    expect(health.llm.embedding?.dimensions).toBe(768);
  });

  it('t2d: Fallback model dùng AbortSignal timeout độc lập khi primary trả về HTTP 503', async () => {
    const signals: AbortSignal[] = [];
    const fetchSpy = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('gemini-3.8-flash')) {
        return new Response('Overloaded', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Fallback OK' }] } }],
          usageMetadata: { totalTokenCount: 12 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const registry = new ModelRegistry({ apiKey: 'test-key', env: {}, fetchFn: fetchSpy });
    const res = await registry.getProvider('RAG_SYNTHESIS').generate('Xin chào');
    expect(res.text).toBe('Fallback OK');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(signals).toHaveLength(2);
    expect(signals[0]).not.toBe(signals[1]);
    expect(registry.getCircuitState('RAG_SYNTHESIS').consecutiveFailures).toBe(0);
  });
});
