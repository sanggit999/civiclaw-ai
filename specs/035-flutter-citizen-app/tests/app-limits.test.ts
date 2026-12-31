import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { appMaxQueryLength } from '../../../src/api/types.js';

const KEYS = { apiKey: 'full-key', appKey: 'app-key' };
const SOURCE = {
  id: 'c1',
  fullReference: 'Khoản 1 Điều 7 Nghị định 168/2024/NĐ-CP',
  docNumber: '168/2024/NĐ-CP',
  content: 'Nội dung điều luật',
  keywords: ['nội bộ'],
  article: 'Điều 7',
};
const CITATION = {
  fullReference: 'Điều 7 Nghị định 168/2024/NĐ-CP',
  article: 'Điều 7',
  docNumber: '168/2024/NĐ-CP',
  isVerified: true,
};

let server: ApiGatewayServer | undefined;

async function start(isGrounded = true) {
  const chat = vi.fn(async () => ({
    answer: 'a',
    isGrounded,
    citations: [CITATION],
    verifiedSources: [SOURCE],
  }));
  const search = vi.fn(() => ({ isFound: true, results: [] }));
  server = createApiGateway({
    config: { port: 0, host: '127.0.0.1', security: KEYS },
    ragPipeline: { chat } as any,
    searchEngine: {
      search,
      updateConfig: () => {},
      getConfig: () => ({}),
      getStopWordsCount: () => 0,
      getDomainSummary: () => [],
    } as any,
  });
  await server.start();
  const base = `http://127.0.0.1:${server.getPort()}`;
  const post = (path: string, body: unknown, key = KEYS.appKey) =>
    fetch(base + path, { method: 'POST', headers: { 'x-api-key': key }, body: JSON.stringify(body) });
  return { post, chat, search };
}

/** Lấy data của sự kiện `done` trong phản hồi SSE */
async function readDone(res: Response) {
  const block = (await res.text()).split('\n\n').find((part) => part.startsWith('event: done'));
  return JSON.parse(block!.split('data: ')[1]);
}

afterEach(async () => {
  await server?.stop();
  server = undefined;
  vi.unstubAllEnvs();
});

describe('Spec 035: giới hạn khách app', () => {
  it('khoá app gửi mode admin cho kết quả như citizen', async () => {
    const { post, search } = await start();

    await (await post('/api/v1/search', { query: 'đèn đỏ', mode: 'admin' })).text();

    // Việc ghi khoảng trống do controller làm (spec 042 kiểm riêng), engine không tự ghi
    expect(search.mock.calls[0]).toMatchObject([{ mode: 'citizen', skipGapLogging: true }]);
  });

  it('khoá app không duyệt kho được bằng query rỗng', async () => {
    const { post, search } = await start();

    const res = await post('/api/v1/search', { query: '', mode: 'admin' });

    expect(res.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
    await res.text();
  });

  it('khoá toàn quyền vẫn duyệt được mode admin', async () => {
    const { post, search } = await start();

    const res = await post('/api/v1/search', { query: '', mode: 'admin' }, KEYS.apiKey);

    expect(res.status).toBe(200);
    expect(search.mock.calls[0]).toMatchObject([{ mode: 'admin' }]);
    await res.text();
  });

  it.each(['/api/v1/chat/stream', '/api/v1/search'])('%s: khoá app gửi 2001 ký tự bị 400', async (path) => {
    const { post, chat, search } = await start();

    const res = await post(path, { query: 'a'.repeat(2001) });

    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain('2000');
    expect(chat).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
  });

  it.each(['/api/v1/chat/stream', '/api/v1/search'])('%s: đúng 2000 ký tự thì qua', async (path) => {
    const { post } = await start();

    const res = await post(path, { query: 'a'.repeat(2000) });

    expect(res.status).toBe(200);
    await res.text();
  });

  it('khoá toàn quyền không bị giới hạn độ dài', async () => {
    const { post } = await start();

    const res = await post('/api/v1/chat/stream', { query: 'a'.repeat(2001) }, KEYS.apiKey);

    expect(res.status).toBe(200);
    await res.text();
  });

  it.each([
    [undefined, 2000],
    ['500', 500],
    ['0', 2000],
    ['-1', 2000],
    ['1.5', 2000],
    ['abc', 2000],
  ])('GATEWAY_APP_MAX_QUERY_LENGTH=%s cho giới hạn %s', (raw, expected) => {
    expect(appMaxQueryLength({ GATEWAY_APP_MAX_QUERY_LENGTH: raw })).toBe(expected);
  });

  it('done có citations và verifiedSources đúng 4 trường', async () => {
    const { post } = await start();

    const done = await readDone(await post('/api/v1/chat/stream', { query: 'đèn đỏ' }));

    const { id, fullReference, docNumber, content } = SOURCE;
    expect(done.citations).toEqual([CITATION]);
    expect(done.verifiedSources).toEqual([{ id, fullReference, docNumber, content }]);
  });

  it('done khi không đủ căn cứ có hai mảng rỗng', async () => {
    const { post } = await start(false);

    const done = await readDone(await post('/api/v1/chat/stream', { query: 'đèn đỏ' }));

    expect(done.citations).toEqual([]);
    expect(done.verifiedSources).toEqual([]);
  });
});
