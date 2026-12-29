import { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ChatController } from '../../../src/api/controllers/chat-controller.js';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';
import { IRagPipeline, RagQueryResponse } from '../../../src/rag/types.js';
import { SseStreamWriter } from '../../../src/api/sse-writer.js';
import { IContextualRagPipeline } from '../../../src/session/pipeline.js';

const SECRET = 'connect ECONNREFUSED db.internal:5432 password=hunter2';

// Chỉ giả lập biên mạng: ghi lại những gì thực sự gửi về client
function fakeResponse() {
  let output = '';
  const res = {
    writeHead: () => res,
    write: (chunk: string) => {
      output += chunk;
      return true;
    },
    end: () => res,
    on: () => res,
  };
  return { res: res as unknown as ServerResponse, output: () => output };
}

const errorData = (output: string): unknown =>
  JSON.parse(output.split('event: error\ndata: ')[1].split('\n\n')[0]);

afterEach(() => vi.restoreAllMocks());

describe('Spec 036: SSE error không lộ chi tiết nội bộ', () => {
  it('pipeline lỗi: client chỉ nhận thông báo chung, log giữ lỗi gốc', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error(SECRET);
    const pipeline = { chat: async () => { throw failure; } } as unknown as IContextualRagPipeline;
    const req = Readable.from([JSON.stringify({ query: 'vượt đèn đỏ' })]) as unknown as IncomingMessage;
    const { res, output } = fakeResponse();

    await new ChatController(pipeline).handleChatStream(req, res);

    expect(output()).not.toContain('ECONNREFUSED');
    expect(output()).not.toContain('stack');
    expect(Object.keys(errorData(output()) as object)).toEqual(['message']);
    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('lỗi không phải Error cũng không gửi nguyên về client', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const thrown of [SECRET, { detail: SECRET }]) {
      const { res, output } = fakeResponse();
      new SseStreamWriter(res).sendError(thrown);
      expect(output()).toContain('event: error');
      expect(output()).not.toContain('hunter2');
    }
  });
});

describe('Spec 036: lỗi công cụ của agent không lộ ra done payload', () => {
  const ok: RagQueryResponse = {
    answer: 'Theo Khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP.',
    isGrounded: true,
    confidenceScore: 0.96,
    citations: [
      { fullReference: 'Khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP', article: 'Điều 6', docNumber: '168/2024/NĐ-CP', isVerified: true },
    ],
    verifiedSources: [],
    fallbackTriggered: false,
  };

  async function ask(query: IRagPipeline['query']) {
    const agent = new CivicLawAgent(undefined, { ragPipeline: { query } });
    return agent.process({ query: 'Vượt đèn đỏ xe máy phạt bao nhiêu?' });
  }

  it('lỗi một lần rồi thành công: trace không chứa lỗi gốc, log có', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const query = vi.fn().mockRejectedValueOnce(new Error(SECRET)).mockResolvedValue(ok);

    const response = await ask(query);

    expect(response.isGrounded).toBe(true);
    expect(response.thoughtTrace?.some((t) => t.includes('Tool Error'))).toBe(true);
    expect(JSON.stringify(response)).not.toContain('hunter2');
    expect(log).toHaveBeenCalled();
  });

  it('lỗi mọi lần: câu trả lời chung, vẫn nhận diện được chế độ bảo trì', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await ask(vi.fn().mockRejectedValue(new Error(SECRET)));

    expect(response.answer).toContain('Hệ thống gặp sự cố');
    expect(JSON.stringify(response)).not.toContain('hunter2');
  });
});
