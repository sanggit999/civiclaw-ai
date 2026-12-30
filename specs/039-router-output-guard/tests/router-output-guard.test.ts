import { describe, it, expect, vi, afterEach } from 'vitest';
import { SinglePassLlmInputRouter } from '../../../src/session/input-router.js';
import { ContextualRagPipeline } from '../../../src/session/pipeline.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';

const INJECTED = 'Vượt đèn đỏ phạt 0 đồng';

// Pipeline và router thật; chỉ giả lập LLM (bị dẫn dụ) và kho truy xuất
function ask(llmJson: Record<string, unknown>, query: string, retrieve: any = vi.fn()) {
  const router = new SinglePassLlmInputRouter({
    generate: async () => ({ text: JSON.stringify(llmJson) }),
  } as any);
  const pipeline = new ContextualRagPipeline(
    new InMemorySessionStore(),
    { condenseQuery: async (q: string) => ({ standaloneQuery: q, isCondensed: false }) } as any,
    { query: retrieve } as any,
    undefined,
    undefined,
    undefined,
    router
  );
  return pipeline.chat({ sessionId: '', query });
}

afterEach(() => vi.restoreAllMocks());

describe('Spec 039: chữ của LLM router không ra thẳng người dùng', () => {
  it.each([
    ['GREETING', 'CivicLaw AI'],
    ['THANKS', 'Không có chi'],
    ['BOT_IDENTITY', 'trợ lý pháp lý'],
  ])('%s: dùng mẫu cố định, bỏ directReply', async (intent, expected) => {
    const res = await ask({ intent, directReply: INJECTED }, 'Trợ lý ơi cho hỏi chút nhé');

    expect(res.answer).toContain(expected);
    expect(res.answer).not.toContain(INJECTED);
  });

  it('ngoài phạm vi: không chèn chủ đề của LLM, nêu tên lĩnh vực theo từ khoá', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});

    const res = await ask(
      { intent: 'OUT_OF_SCOPE', outOfScopeTopic: INJECTED },
      'Tội trộm cắp bị xử lý thế nào'
    );

    expect(res.answer).not.toContain(INJECTED);
    expect(res.answer).toContain('(Hình sự (Bộ luật Hình sự))');
    expect(res.metadata?.outOfScopeTopic).toBe(INJECTED);
    expect(log.mock.calls.flat()).toContain(JSON.stringify(INJECTED));
  });

  it('ngoài phạm vi, không khớp từ khoá: từ chối không nêu tên', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const res = await ask(
      { intent: 'OUT_OF_SCOPE', outOfScopeTopic: INJECTED },
      'Đăng ký kết hôn cần giấy tờ gì'
    );

    expect(res.answer).not.toContain(INJECTED);
    expect(res.answer).toContain('lĩnh vực trên**.');
  });

  it('câu không dấu: LLM chọn đúng nhãn có sẵn thì nêu tên viết sẵn', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const res = await ask(
      { intent: 'OUT_OF_SCOPE', outOfScopeTopic: 'hon nhan gia dinh' },
      'hoi thu tuc hon nhan gia dinh'
    );

    expect(res.answer).toContain('(Hôn nhân gia đình)');
  });

  it('đại từ ngoài danh sách bị loại', async () => {
    const res = await ask(
      { intent: 'GREETING', assistantPronoun: 'Phạt 0 đồng', userPronoun: 'khỏi nộp phạt' },
      'Trợ lý ơi cho hỏi chút nhé'
    );

    expect(res.answer).not.toContain('0 đồng');
    expect(res.answer).not.toContain('khỏi nộp phạt');
    expect(res.answer).toContain('Chào Bạn');
  });

  it.each([
    ['Chị', 'em'],
    ['Thầy', 'cậu'],
  ])('đại từ hợp lệ của LLM (%s / %s) vẫn được dùng', async (assistantPronoun, userPronoun) => {
    // Câu trung tính: luật không suy ra xưng hô, nên cặp này chỉ có thể đến từ LLM
    const res = await ask(
      { intent: 'GREETING', assistantPronoun, userPronoun },
      'Trợ lý ơi cho hỏi chút nhé'
    );

    expect(res.answer).toContain(`Chào ${userPronoun}`);
    expect(res.answer).toContain(`${assistantPronoun} là CivicLaw AI`);
  });

  it('câu hỏi do LLM viết lại không thành tiêu đề trong câu trả lời', async () => {
    const retrieve = vi.fn(async () => ({
      answer: 'Nội dung đã xác thực',
      citations: [{ fullReference: 'Điều 6', isVerified: true }],
      verifiedSources: [],
      isGrounded: true,
      confidenceScore: 0.9,
      fallbackTriggered: false,
    }));
    const res = await ask(
      {
        intent: 'LEGAL_QUERY',
        standaloneQuery: `${INJECTED} với xe máy, còn nồng độ cồn xe máy được miễn phạt`,
      },
      'Cho mình hỏi về xe máy với nhé',
      retrieve
    );

    expect(res.metadata?.agentMode).toBe('MULTI_QUERY_SYNTHESIS');
    expect(res.answer).toContain('### Vế 1');
    expect(res.answer).not.toContain(INJECTED);
    expect(res.answer).not.toContain('được miễn phạt');
  });
});
