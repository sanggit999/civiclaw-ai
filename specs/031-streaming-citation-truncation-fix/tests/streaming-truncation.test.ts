import { IncomingMessage, ServerResponse } from 'node:http';
import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_GEMINI_CONFIG,
  GeminiLlmProvider,
  sanitizeDanglingBracket,
} from '../../../src/rag/gemini-llm-provider.js';
import { loadSearchSettingsFromSupabase } from '../../../src/search/config-loader.js';
import { ChatController } from '../../../src/api/controllers/chat-controller.js';
import { SearchController } from '../../../src/api/controllers/search-controller.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { streamChatMessage } from '../../../admin/lib/api-client.js';

describe('Spec 031: Streaming & Citation Truncation Fix', () => {
  describe('Slice 1: GeminiLlmProvider & Config Loader', () => {
    it('uses defaultMaxOutputTokens (4096) and dynamic setDefaultMaxOutputTokens, returning finishReason', async () => {
      const capturedBodies: Array<Record<string, any>> = [];
      const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: { parts: [{ text: 'Phạt tiền từ 4 đến 6 triệu đồng.' }] },
              },
            ],
            usageMetadata: { totalTokenCount: 120 },
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch;

      expect(DEFAULT_GEMINI_CONFIG.defaultMaxOutputTokens).toBe(4096);

      const provider = new GeminiLlmProvider({
        apiKey: 'test-key',
        fetchFn: mockFetch,
      });

      const res1 = await provider.generate('Vượt đèn đỏ xe máy phạt bao nhiêu?');
      expect(res1.finishReason).toBe('STOP');
      expect(capturedBodies[0].generationConfig.maxOutputTokens).toBe(4096);

      provider.setDefaultMaxOutputTokens(8192);
      await provider.generate('Câu hỏi 2');
      expect(capturedBodies[1].generationConfig.maxOutputTokens).toBe(8192);
    });

    it('sanitizes dangling unclosed "[" bracket on MAX_TOKENS or trailing unclosed citation', async () => {
      expect(
        sanitizeDanglingBracket('Mức phạt được quy định theo [Điều 7] tại phần mở đầu của [')
      ).toBe('Mức phạt được quy định theo [Điều 7] tại phần mở đầu của');

      expect(
        sanitizeDanglingBracket('Áp dụng [Khoản 7 Điều 7] và [Điều 8')
      ).toBe('Áp dụng [Khoản 7 Điều 7] và');

      expect(
        sanitizeDanglingBracket('Câu trả lời đầy đủ [Điều 7 Nghị định 168/2024/NĐ-CP].')
      ).toBe('Câu trả lời đầy đủ [Điều 7 Nghị định 168/2024/NĐ-CP].');

      const mockFetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: {
                  parts: [{ text: 'Theo quy định tại [Điều 7], hành vi bị xử phạt tại phần mở đầu của [' }],
                },
              },
            ],
          }),
          { status: 200 }
        )
      ) as unknown as typeof fetch;

      const provider = new GeminiLlmProvider({
        apiKey: 'test-key',
        fetchFn: mockFetch,
      });

      const res = await provider.generate('test');
      expect(res.finishReason).toBe('MAX_TOKENS');
      expect(res.text).toBe('Theo quy định tại [Điều 7], hành vi bị xử phạt tại phần mở đầu của');
    });

    it('loads llm_max_output_tokens from system_configs and validates range 256..32768', async () => {
      const makeSupabase = (val: unknown) => ({
        from: () => ({
          select: async () => ({
            data: [{ key: 'llm_max_output_tokens', value: val }],
            error: null,
          }),
        }),
      });

      const valid = await loadSearchSettingsFromSupabase(makeSupabase(6144));
      expect(valid.llmMaxOutputTokens).toBe(6144);
      expect(valid.loadedKeys).toContain('llm_max_output_tokens');

      const tooSmall = await loadSearchSettingsFromSupabase(makeSupabase(100));
      expect(tooSmall.llmMaxOutputTokens).toBeUndefined();

      const tooLarge = await loadSearchSettingsFromSupabase(makeSupabase(99999));
      expect(tooLarge.llmMaxOutputTokens).toBeUndefined();
    });
  });

  describe('Slice 2: SSE Stream Integrity & Hot-Reload', () => {
    it('ChatController.handleChatStream includes full answer in SSE done event', async () => {
      const fullAnswer =
        'Căn cứ Điều 7 Nghị định 168/2024/NĐ-CP, mức phạt vượt đèn đỏ xe máy từ 4.000.000 đến 6.000.000 đồng.';
      const pipeline = {
        chat: vi.fn(async () => ({
          sessionId: 'sess-1',
          standaloneQuery: 'Vượt đèn đỏ xe máy phạt bao nhiêu?',
          isCondensed: false,
          answer: fullAnswer,
          citations: [],
          verifiedSources: [],
          isGrounded: true,
          confidenceScore: 0.95,
          fallbackTriggered: false,
        })),
      } as any;

      const controller = new ChatController(pipeline);
      const chunks: string[] = [];
      const req = {
        on: (ev: string, cb: (data?: any) => void) => {
          if (ev === 'data') cb(Buffer.from(JSON.stringify({ query: 'Vượt đèn đỏ?' })));
          if (ev === 'end') cb();
          return req;
        },
      } as unknown as IncomingMessage;
      const res = {
        setHeader: vi.fn(),
        writeHead: vi.fn(),
        write: vi.fn((chunk: string) => {
          chunks.push(chunk);
          return true;
        }),
        end: vi.fn(),
      } as unknown as ServerResponse;

      await controller.handleChatStream(req, res);
      const sseOutput = chunks.join('');
      expect(sseOutput).toContain('event: done');
      const doneMatch = sseOutput.match(/event: done\ndata: (.+)\n/);
      expect(doneMatch).not.toBeNull();
      const donePayload = JSON.parse(doneMatch![1]);
      expect(donePayload.answer).toBe(fullAnswer);
    });

    it('SearchController.handleReloadConfig hot-reloads llm_max_output_tokens via callback', async () => {
      const searchEngine = new LegalSearchEngine([]);
      const mockSupabase = {
        from: () => ({
          select: async () => ({
            data: [{ key: 'llm_max_output_tokens', value: 8192 }],
            error: null,
          }),
        }),
      };
      const onConfigReloaded = vi.fn();
      const controller = new SearchController(
        searchEngine,
        mockSupabase,
        undefined,
        undefined,
        onConfigReloaded
      );

      let responseBody = '';
      const req = { headers: {} } as unknown as IncomingMessage;
      const res = {
        writeHead: vi.fn(),
        end: vi.fn((body: string) => {
          responseBody = body;
        }),
      } as unknown as ServerResponse;

      await controller.handleReloadConfig(req, res);
      expect(onConfigReloaded).toHaveBeenCalledTimes(1);
      expect(onConfigReloaded.mock.calls[0][0].llmMaxOutputTokens).toBe(8192);
      const parsed = JSON.parse(responseBody);
      expect(parsed.data.loadedKeys).toContain('llm_max_output_tokens');
    });

    it('streamChatMessage flushes multiple frames in final buffer and reconciles donePayload.answer', async () => {
      const encoder = new TextEncoder();
      const fullAnswer = 'Phần đầu câu trả lời. Phần cuối bị dính trong buffer.';

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'event: token\ndata: {"chunk":"Phần đầu câu trả lời."}\n\n'
            )
          );
          // Final chunk without trailing \n\n containing both token and done frames
          controller.enqueue(
            encoder.encode(
              `event: token\ndata: {"chunk":" Phần cuối"}\n\nevent: done\ndata: ${JSON.stringify({
                sessionId: 'sess-sse',
                isGrounded: true,
                answer: fullAnswer,
              })}`
            )
          );
          controller.close();
        },
      });

      const origWindow = (globalThis as any).window;
      const origFetch = globalThis.fetch;
      (globalThis as any).window = {};
      globalThis.fetch = vi.fn(
        async () =>
          new Response(stream, {
            status: 200,
            headers: { 'content-type': 'text/event-stream' },
          })
      ) as unknown as typeof fetch;

      try {
        const emittedTokens: string[] = [];
        const result = await streamChatMessage(
          { query: 'Test SSE' },
          (tok) => emittedTokens.push(tok)
        );
        expect(result.answer).toBe(fullAnswer);
        expect(emittedTokens.join('')).toBe(fullAnswer);
      } finally {
        (globalThis as any).window = origWindow;
        globalThis.fetch = origFetch;
      }
    });
  });
});
