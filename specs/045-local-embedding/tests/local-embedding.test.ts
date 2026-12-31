import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { OllamaEmbeddingProvider } from '../../../src/rag/ollama-embedding-provider.js';
import { createEmbeddingSetup } from '../../../src/rag/embedding-setup.js';
import { SupabaseLegalRepository } from '../../../src/storage/supabase-legal-repo.js';
import { backfillEmbeddings } from '../../../src/storage/embedding-backfill.js';
import { HybridLegalRetriever } from '../../../src/search/hybrid-retriever.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
// @ts-expect-error script .mjs không có khai báo kiểu
import { toSupabaseRow } from '../../../scripts/upload-chunks-to-supabase.mjs';

// Nguồn độc lập cho tên cột, tên hàm và số chiều
const SQL = readFileSync(new URL('../migration.sql', import.meta.url), 'utf8');

const vector = (n = 1024) => Array.from({ length: n }, () => 0.1);
const okFetch = (dim = 1024) =>
  vi.fn(async (_url: string, init: { body: string }) => ({
    ok: true,
    status: 200,
    json: async () => ({ embeddings: JSON.parse(init.body).input.map(() => vector(dim)) }),
  }));
const gemini = () => ({ embedQuery: vi.fn(), embedDocuments: vi.fn() });

describe('Spec 045: cấu hình nhà cung cấp embedding', () => {
  it('ollama: dùng cột và hàm có trong migration, 1024 chiều, ngưỡng chặt', () => {
    const setup = createEmbeddingSetup({ EMBEDDING_PROVIDER: 'ollama' }, gemini);

    expect(setup.modelName).toBe('bge-m3');
    expect(SQL).toContain(`${setup.column} VECTOR(${setup.dimensions})`);
    expect(SQL).toContain(`public.${setup.matchRpc} (`);
    expect(setup.retrieverConfig.semanticConfidenceFloor).toBe(0.72);
  });

  it.each([{}, { EMBEDDING_PROVIDER: 'gemini' }])('mặc định và gemini giữ như trước: %o', (env) => {
    const setup = createEmbeddingSetup({ ...env, GEMINI_API_KEY: 'k' }, gemini);

    expect(setup.column).toBe('embedding');
    expect(setup.matchRpc).toBe('match_legal_chunks');
    expect(setup.retrieverConfig).toEqual({});
    expect(setup.provider).toBeDefined();
  });

  it('gemini không có khoá thì không có provider', () => {
    expect(createEmbeddingSetup({}, gemini).provider).toBeUndefined();
  });

  it('giá trị lạ thì báo lỗi rõ, không âm thầm gửi ra Gemini', () => {
    expect(() => createEmbeddingSetup({ EMBEDDING_PROVIDER: 'olama' }, gemini)).toThrow('EMBEDDING_PROVIDER');
  });

  it('kho gọi đúng hàm RPC được cấu hình', async () => {
    const rpc = vi.fn(async () => ({ data: [], error: null }));
    await new SupabaseLegalRepository({ rpc } as any, 'match_legal_chunks_local').search('q');

    expect(rpc).toHaveBeenCalledWith('match_legal_chunks_local', expect.anything());
  });
});

describe('Spec 045: provider Ollama', () => {
  it('gọi /api/embed của máy local và trả vector', async () => {
    const fetchFn = okFetch();
    const provider = new OllamaEmbeddingProvider({ baseUrl: 'http://localhost:11434/', fetchFn: fetchFn as any });

    expect(await provider.embedQuery('vượt đèn đỏ')).toHaveLength(1024);
    expect(fetchFn.mock.calls[0][0]).toBe('http://localhost:11434/api/embed');
  });

  it('sai số chiều thì báo lỗi', async () => {
    const provider = new OllamaEmbeddingProvider({ fetchFn: okFetch(768) as any });

    await expect(provider.embedQuery('x')).rejects.toThrow('1024');
  });

  it('Ollama tắt: tra cứu vẫn chạy theo từ khoá', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const down = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const search = vi.fn(async () => []);
    const retriever = new HybridLegalRetriever(
      new LegalSearchEngine([]),
      { search },
      new OllamaEmbeddingProvider({ fetchFn: down as any })
    );

    const out = await retriever.search('vượt đèn đỏ xe máy');

    expect(out.retrievalMode).toBe('lexical_fallback');
    expect(search).not.toHaveBeenCalled();
  });
});

describe('Spec 045: tạo vector', () => {
  const chunk = (id: string) => ({
    id,
    docNumber: 'x',
    domain: 'TRAFFIC' as const,
    article: 'Điều 1',
    fullReference: `Điều 1 ${id}`,
    content: 'nội dung',
  });

  /** Bảng giả: chỉ trả các id còn thiếu vector ở cột được hỏi */
  function fakeClient(missing: string[]) {
    const upsert = vi.fn(async (_rows: Record<string, unknown>[], _options: object) => ({ error: null }));
    const is = vi.fn(() => ({ order: () => ({ range: async () => ({ data: missing.map((id) => ({ id })), error: null }) }) }));
    return { client: { from: () => ({ select: () => ({ is }), upsert }) } as any, upsert, is };
  }

  it('chỉ tạo phần còn thiếu và không đụng cột embedding cũ', async () => {
    const { client, upsert, is } = fakeClient(['b', 'c']);
    const provider = { embedQuery: vi.fn(), embedDocuments: vi.fn(async (items: unknown[]) => items.map(() => vector())) };

    const done = await backfillEmbeddings({
      client,
      provider,
      column: 'embedding_local',
      chunks: [chunk('a'), chunk('b'), chunk('c')],
      batchSize: 1,
    });

    expect(done).toBe(2);
    expect(is).toHaveBeenCalledWith('embedding_local', null);
    const rows = upsert.mock.calls.flatMap(([batch]) => batch);
    expect(rows.map((r) => r.id)).toEqual(['b', 'c']);
    for (const row of rows) {
      expect(row).not.toHaveProperty('embedding');
      expect(row.embedding_local).toHaveLength(1024);
    }
  });
});

describe('Spec 045: nạp lại nội dung luật', () => {
  const source = { id: 'a', docNumber: 'x', domain: 'TRAFFIC', article: 'Điều 1', fullReference: 'Điều 1', content: 'mới' };

  it.each(['embedding', 'embedding_local'])('reset chỉ xoá cột đang dùng: %s', (column) => {
    const row = toSupabaseRow(source, true, column);

    expect(row[column]).toBeNull();
    expect(Object.keys(row).filter((k) => k.startsWith('embedding'))).toEqual([column]);
  });

  it('không reset thì không đụng cột vector nào', () => {
    const row = toSupabaseRow(source, false, 'embedding_local');

    expect(Object.keys(row).filter((k) => k.startsWith('embedding'))).toEqual([]);
  });
});
