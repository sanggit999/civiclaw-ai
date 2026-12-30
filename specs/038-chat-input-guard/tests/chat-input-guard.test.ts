import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';

const QUESTION = 'Vượt đèn đỏ xe máy bị phạt bao nhiêu?';
const ANSWER = { answer: 'a', citations: [], isGrounded: true, confidenceScore: 0.9 };

let server: ApiGatewayServer | undefined;

// Gateway và agent thật; chỉ giả lập DB cấu hình, kho truy xuất và lớp phiên chat
async function start(dbThreshold = 0.8) {
  const retrieve = vi.fn(async (_request: { confidenceThreshold?: number }) => ANSWER);
  const agent = new CivicLawAgent({ confidenceThreshold: 0.65 }, { ragPipeline: { query: retrieve } as any });
  const chat = vi.fn(async (request: any) => agent.query(request));
  const supabase: any = {
    from: () => ({
      select: async () => ({ data: [{ key: 'confidence_threshold', value: dbThreshold }], error: null }),
    }),
  };
  server = createApiGateway({
    config: { port: 0, host: '127.0.0.1' },
    supabaseClient: supabase,
    ragPipeline: { chat } as any,
    searchEngine: {
      updateConfig: () => {},
      getConfig: () => ({}),
      getStopWordsCount: () => 0,
      getDomainSummary: () => [],
    } as any,
    thresholdTarget: agent,
  });
  await server.start();
  const base = `http://127.0.0.1:${server.getPort()}`;
  const post = (path: string, body: unknown = {}) =>
    fetch(base + path, { method: 'POST', body: JSON.stringify(body) });
  return { post, chat, retrieve };
}

afterEach(async () => {
  await server?.stop();
  server = undefined;
  vi.unstubAllEnvs();
});

const PATHS = ['/api/v1/chat', '/api/v1/chat/stream'];

describe('Spec 038: bảo vệ đầu vào chat', () => {
  it.each(PATHS)('%s: bỏ qua confidenceThreshold của client', async (path) => {
    const { post, chat, retrieve } = await start();

    const res = await post(path, { query: QUESTION, confidenceThreshold: 0 });
    await res.text();

    expect(res.status).toBe(200);
    expect(chat.mock.calls[0][0].confidenceThreshold).toBeUndefined();
    expect(retrieve.mock.calls[0][0].confidenceThreshold).toBe(0.65);
  });

  it('reload-config: câu hỏi tiếp theo dùng ngưỡng mới', async () => {
    vi.stubEnv('GATEWAY_ADMIN_SECRET', '');
    const { post, retrieve } = await start(0.8);

    await (await post('/api/v1/search/reload-config')).text();
    await (await post('/api/v1/chat', { query: QUESTION })).text();

    expect(retrieve.mock.calls[0][0].confidenceThreshold).toBe(0.8);
  });

  it.each(PATHS.flatMap((path) => [
    [path, 'query', { query: 123 }],
    [path, 'sessionId', { query: QUESTION, sessionId: 5 }],
    [path, 'domain', { query: QUESTION, domain: ['LAND'] }],
  ]))('%s: "%s" sai kiểu trả 400', async (path, field, body) => {
    const { post, chat } = await start();

    const res = await post(path as string, body);

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain(`"${field}"`);
    expect(chat).not.toHaveBeenCalled();
  });

  it.each(PATHS)('%s: sessionId, domain null vẫn được xử lý', async (path) => {
    const { post, chat } = await start();

    const res = await post(path, { query: QUESTION, sessionId: null, domain: null });
    await res.text();

    expect(res.status).toBe(200);
    expect(chat.mock.calls[0][0]).toMatchObject({ sessionId: '', domain: undefined });
  });
});
