import { describe, it, expect, vi, afterEach } from 'vitest';
import { GeminiLlmProvider } from '../../../src/rag/gemini-llm-provider.js';
import { OpenAiCompatibleLlmProvider } from '../../../src/rag/openai-llm-provider.js';
import { FallbackLlmProvider, withLlmFallback } from '../../../src/rag/fallback-llm-provider.js';
import { ContextualRagPipeline } from '../../../src/session/pipeline.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';
import { RuleAndLlmQueryCondenser } from '../../../src/session/query-condenser.js';
import { SinglePassLlmInputRouter } from '../../../src/session/input-router.js';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';
import { GroundedRagPipeline } from '../../../src/rag/pipeline.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';

const ENV = {
  LLM_FALLBACK_API_KEY: 'fallback-secret',
  LLM_FALLBACK_BASE_URL: 'https://llm.example/v1',
  LLM_FALLBACK_MODEL: 'demo-model',
};

// Gemini thật, chỉ giả lập mạng
function gemini(status: number) {
  const fetchFn = vi.fn(async () =>
    status === 200
      ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'từ Gemini' }] } }] }))
      : new Response('{}', { status })
  );
  return new GeminiLlmProvider({ apiKey: 'gemini-key', modelName: 'g', fetchFn: fetchFn as typeof fetch });
}

// Nhà cung cấp dự phòng được gọi qua fetch toàn cục
function stubFallback(content = 'từ dự phòng', status = 200, finishReason = 'stop') {
  const fetchFn = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(
        JSON.stringify({ choices: [{ message: { content }, finish_reason: finishReason }] }),
        { status }
      )
  );
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const sentBody = (fetchFn: ReturnType<typeof stubFallback>, call = 0) =>
  JSON.parse(String(fetchFn.mock.calls[call][1].body));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Lát 1: Gemini lỗi thì dự phòng trả lời', () => {
  it('Gemini 403 → dự phòng trả lời', async () => {
    const fallback = stubFallback();
    const result = await withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV).generate('hỏi');
    expect(result.text).toBe('từ dự phòng');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('Gemini ok → không gọi dự phòng', async () => {
    const fallback = stubFallback();
    const result = await withLlmFallback(gemini(200), 'RAG_SYNTHESIS', ENV).generate('hỏi');
    expect(result.text).toBe('từ Gemini');
    expect(fallback).not.toHaveBeenCalled();
  });

  it('body và header đúng kiểu chat/completions', async () => {
    const fallback = stubFallback();
    await withLlmFallback(gemini(429), 'ROUTER_REWRITE', ENV).generate('câu hỏi', {
      systemInstruction: 'luật chơi',
      temperature: 0.1,
      maxOutputTokens: 100,
    });
    const [url, init] = fallback.mock.calls[0];
    expect(url).toBe('https://llm.example/v1/chat/completions');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer fallback-secret');
    expect(sentBody(fallback)).toEqual({
      model: 'demo-model',
      messages: [
        { role: 'system', content: 'luật chơi' },
        { role: 'user', content: 'câu hỏi' },
      ],
      temperature: 0.1,
      max_tokens: 100,
    });
  });

  it('baseUrl có "/" cuối không sinh "//"', async () => {
    const fallback = stubFallback();
    await withLlmFallback(gemini(503), 'RAG_SYNTHESIS', {
      ...ENV,
      LLM_FALLBACK_BASE_URL: 'https://llm.example/v1/',
    }).generate('hỏi');
    expect(fallback.mock.calls[0][0]).toBe('https://llm.example/v1/chat/completions');
  });
});

describe('Lát 2: lỗi và cấu hình', () => {
  it('cả hai lỗi → ném lỗi không chứa khoá, log cũng không', async () => {
    stubFallback('', 401);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = await withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV)
      .generate('hỏi')
      .catch((e: Error) => e);
    expect((error as Error).message).toContain('401');
    const logged = JSON.stringify(warn.mock.calls) + (error as Error).message;
    expect(logged).toContain('403');
    expect(logged).not.toContain('fallback-secret');
    expect(logged).not.toContain('gemini-key');
  });

  it('200 nhưng rỗng là lỗi', async () => {
    stubFallback('   ');
    await expect(
      withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV).generate('hỏi')
    ).rejects.toThrow('rỗng');
  });

  it('quá hạn thì ném lỗi', async () => {
    const hanging = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    const provider = new OpenAiCompatibleLlmProvider({
      apiKey: 'k',
      baseUrl: 'https://llm.example/v1',
      model: 'm',
      timeoutMs: 20,
      fetchFn: hanging,
    });
    await expect(provider.generate('hỏi')).rejects.toThrow('quá hạn');
  });

  it.each(['LLM_FALLBACK_API_KEY', 'LLM_FALLBACK_BASE_URL', 'LLM_FALLBACK_MODEL'])(
    'thiếu %s → trả đúng provider chính',
    (name) => {
      const primary = gemini(200);
      expect(withLlmFallback(primary, 'RAG_SYNTHESIS', { ...ENV, [name]: '' })).toBe(primary);
    }
  );

  it.each(['-1', '1.5', 'abc'])('timeout cấu hình sai (%s) → dùng mặc định', async (value) => {
    const fallback = stubFallback();
    const llm = withLlmFallback(gemini(403), 'RAG_SYNTHESIS', { ...ENV, LLM_FALLBACK_TIMEOUT_MS: value });
    expect((await llm.generate('hỏi')).text).toBe('từ dự phòng');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('LLM_FALLBACK_REASONING_EFFORT được gửi đi khi có đặt, không đặt thì không gửi', async () => {
    const fallback = stubFallback();
    await withLlmFallback(gemini(403), 'RAG_SYNTHESIS', { ...ENV, LLM_FALLBACK_REASONING_EFFORT: 'low' }).generate('hỏi');
    await withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV).generate('hỏi');
    expect(sentBody(fallback, 0).reasoning_effort).toBe('low');
    expect(sentBody(fallback, 1)).not.toHaveProperty('reasoning_effort');
  });

  it('cắt ngoặc trích dẫn dở dang', async () => {
    stubFallback('Phạt tiền theo [Điều 7', 200, 'length');
    const result = await withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV).generate('hỏi');
    expect(result.text).toBe('Phạt tiền theo');
  });
});

describe('Lát 3: không gửi nội dung hợp đồng sang dự phòng', () => {
  const CONTRACT = 'Kiểm tra điều khoản hợp đồng: Điều 1: MATKHAU-HOPDONG thử việc 6 tháng không đóng BHXH.';
  const NO_GROUNDS = {
    answer: 'Chưa có căn cứ.',
    isGrounded: false,
    confidenceScore: 0,
    citations: [],
    verifiedSources: [],
    fallbackTriggered: true,
  };

  // Pipeline thật, router LLM là Gemini lỗi + dự phòng
  function pipeline(keepContractTurnsFromLlm: boolean) {
    const router = new FallbackLlmProvider(
      gemini(403),
      new OpenAiCompatibleLlmProvider({ apiKey: 'k', baseUrl: 'https://llm.example/v1', model: 'm', timeoutMs: 1000 })
    );
    const store = new InMemorySessionStore();
    const rag = { query: vi.fn(async () => NO_GROUNDS), ask: vi.fn(async () => NO_GROUNDS) };
    const condenser = new RuleAndLlmQueryCondenser(router);
    return new ContextualRagPipeline(
      store,
      condenser,
      rag as never,
      { keepContractTurnsFromLlm },
      new CivicLawAgent(undefined, { ragPipeline: rag as never }),
      undefined,
      new SinglePassLlmInputRouter(router)
    );
  }

  const allSent = (fetchFn: ReturnType<typeof stubFallback>) =>
    fetchFn.mock.calls.map((c) => String(c[1].body)).join('\n');

  it('thẩm định hợp đồng khi đã có lịch sử không gọi LLM router', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = stubFallback('{}');
    const chat = pipeline(true);
    const { sessionId } = await chat.chat({ query: 'vượt đèn đỏ xe máy phạt bao nhiêu' });
    fallback.mockClear();
    await chat.chat({ sessionId, query: CONTRACT });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('lượt hỏi sau không mang hợp đồng trong lịch sử ra ngoài', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = stubFallback('{}');
    const chat = pipeline(true);
    const { sessionId } = await chat.chat({ query: CONTRACT });
    await chat.chat({ sessionId, query: 'vậy mức phạt cho công ty là bao nhiêu' });
    expect(fallback).toHaveBeenCalled();
    expect(allSent(fallback)).not.toContain('MATKHAU-HOPDONG');
  });

  it('không bật dự phòng → lịch sử giữ nguyên như trước', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = stubFallback('{}');
    const chat = pipeline(false);
    const { sessionId } = await chat.chat({ query: CONTRACT });
    await chat.chat({ sessionId, query: 'vậy mức phạt cho công ty là bao nhiêu' });
    expect(allSent(fallback)).toContain('MATKHAU-HOPDONG');
  });

  it('khách app dán hợp đồng → không lời gọi nào ra ngoài, báo chưa hỗ trợ', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = stubFallback('{}');
    const result = await pipeline(true).chat({ query: CONTRACT, allowContractTools: false });
    expect(fallback).not.toHaveBeenCalled();
    expect(result.isGrounded).toBe(false);
    expect(result.citations).toEqual([]);
    expect(result.answer).toContain('chưa hỗ trợ thẩm định hợp đồng');
  });

  it.each([
    'Hợp đồng lao động thử việc 6 tháng có hợp pháp không?',
    'Hợp đồng thuê nhà không hoàn cọc có trái luật không?',
    'Điều khoản không đóng BHXH trong hợp đồng có trái luật không?',
    'Kiểm tra giúp em hợp đồng thử việc tối đa mấy tháng',
    'Chủ nhà giữ khoản 2.000.000 đồng tiền cọc theo hợp đồng thuê nhà thì có hợp pháp không?',
    'Điều khoản phạt khoản 1.5 triệu nếu đi trễ có hợp pháp không?',
    'Hợp đồng của tôi ghi thử việc 6 tháng ở điều 3. Như vậy có hợp pháp không?',
  ])('khách app hỏi luật bình thường không bị từ chối: %s', async (query) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFallback('{}');
    const result = await pipeline(true).chat({ query, allowContractTools: false });
    expect(result.answer).not.toContain('chưa hỗ trợ thẩm định hợp đồng');
  });

  it.each([
    'Kiểm tra hợp đồng này có hợp pháp không "MATKHAU thử việc 6 tháng, không đóng bảo hiểm"',
    'Rà soát điều khoản giúp em: MATKHAU người lao động thử việc 6 tháng không đóng BHXH',
    'Kiểm tra hợp đồng giúp em\nĐiều 1. MATKHAU thử việc 6 tháng',
    'Kiểm tra giúp hợp đồng này Điều 1. MATKHAU thử việc 180 ngày không lương'.normalize('NFD'),
    'Kiem tra giup hop dong nay Dieu 1. MATKHAU thu viec 180 ngay khong luong',
    'KIỂM TRA HỢP ĐỒNG NÀY ĐIỀU 2. MATKHAU THỬ VIỆC 180 NGÀY',
  ])('khách app dán đoạn văn bản thì bị chặn: %s', async (query) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallback = stubFallback('{}');
    await pipeline(true).chat({ query, allowContractTools: false });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('router trả JSON bọc ``` vẫn hiểu', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFallback('```json\n{"intent":"GREETING","directReply":"Chào bạn"}\n```');
    const router = new SinglePassLlmInputRouter(withLlmFallback(gemini(403), 'ROUTER_REWRITE', ENV));
    const route = await router.route('xin chào bạn nhé hôm nay', []);
    expect(route.usedLlm).toBe(true);
    expect(route.intent).toBe('GREETING');
  });
});

describe('Câu trả lời dự phòng qua đúng bộ kiểm chứng', () => {
  const chunk = {
    id: 'c1',
    docNumber: '168/2024/NĐ-CP',
    domain: 'TRAFFIC' as const,
    article: 'Điều 7',
    fullReference: 'Khoản 7 Điều 7 Nghị định 168/2024/NĐ-CP',
    content: 'Không chấp hành hiệu lệnh của đèn tín hiệu giao thông.',
    keywords: [],
  };

  const ask = (llm: ReturnType<typeof withLlmFallback>) =>
    new GroundedRagPipeline(
      { search: async () => ({ results: [{ chunk, score: 0.9 }], topScore: 0.9 }) } as never,
      { recordQuery: async () => {} } as never,
      llm,
      new RegexCitationVerifier()
    ).query({ query: 'vượt đèn đỏ' });

  it('trích dẫn sai → thiếu căn cứ', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFallback('Phạt nặng [Điều 999 Nghị định 168/2024/NĐ-CP].');
    const result = await ask(withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV));
    expect(result.isGrounded).toBe(false);
  });

  it('cả hai lỗi → trích nguyên văn, không lộ lỗi', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFallback('', 500);
    const result = await ask(withLlmFallback(gemini(403), 'RAG_SYNTHESIS', ENV));
    expect(result.degradedMode).toBe(true);
    expect(result.answer).toContain(chunk.content);
    expect(result.answer).not.toMatch(/HTTP|LLM dự phòng/);
  });
});
