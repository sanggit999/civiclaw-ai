import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { ContextualRagPipeline } from '../../../src/session/pipeline.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';
import { InMemoryContractVersionStore } from '../../../src/contract/in-memory-version-store.js';
import { ContractLifecycleManager } from '../../../src/contract/contract-lifecycle-manager.js';

const KEYS = { apiKey: 'full-key', appKey: 'app-key' };
const SECRET = 'CCCD 012345678901';
const NO_GROUNDS = { answer: 'Chưa có căn cứ.', isGrounded: false, confidenceScore: 0, citations: [], verifiedSources: [], fallbackTriggered: true };

let server: ApiGatewayServer | undefined;

// Gateway, pipeline và agent thật; chỉ giả lập kho truy xuất luật
async function start(ragResult: Record<string, unknown> | ((query: string) => Record<string, unknown>) = NO_GROUNDS) {
  const store = new InMemoryContractVersionStore();
  const lifecycle = new ContractLifecycleManager({ versionStore: store });
  const v1 = await lifecycle.uploadAndAudit({ title: 'Hợp đồng mật', category: 'labor', fileBuffer: 'Điều 1: Thử việc 30 ngày.', fileName: 'a.txt', fileType: 'txt' });
  await lifecycle.uploadAndAudit({ documentId: v1.document.id, fileBuffer: `Điều 1: Thử việc 180 ngày không lương, giữ ${SECRET}.`, fileName: 'b.txt', fileType: 'txt' });

  const rag = {
    query: vi.fn(async (request: { query: string }) =>
      typeof ragResult === 'function' ? ragResult(request.query) : { ...ragResult }
    ),
  } as any;
  const agent = new CivicLawAgent(undefined, { ragPipeline: rag, versionStore: store });
  const pipeline = new ContextualRagPipeline(
    new InMemorySessionStore(),
    { condenseQuery: async (q: string) => ({ standaloneQuery: q, isCondensed: false }) } as any,
    rag,
    undefined,
    agent
  );
  server = createApiGateway({ config: { port: 0, host: '127.0.0.1', security: KEYS }, ragPipeline: pipeline });
  await server.start();
  const url = `http://127.0.0.1:${server.getPort()}/api/v1/chat/stream`;
  const ask = async (query: string, key: string) => {
    const res = await fetch(url, { method: 'POST', headers: { 'x-api-key': key }, body: JSON.stringify({ query }) });
    const text = await res.text();
    const done = text.split('\n\n').find((part) => part.startsWith('event: done'))!;
    return { text, done: JSON.parse(done.split('data: ')[1]) };
  };
  return { ask, rag, documentId: v1.document.id };
}

afterEach(async () => {
  await server?.stop();
  server = undefined;
});

const CONTRACT_QUERIES = [
  (id: string) => `so sánh phiên bản hợp đồng ${id}`,
  () => 'rà soát điều khoản hợp đồng: thử việc 180 ngày không lương',
];

describe('Spec 035: khách app không chạm tới dữ liệu hợp đồng', () => {
  it.each(CONTRACT_QUERIES)('không chạy công cụ hợp đồng qua chat (%#)', async (build) => {
    const { ask, documentId } = await start();

    const { text } = await ask(build(documentId), KEYS.appKey);

    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('Hợp đồng mật');
    expect(text).not.toMatch(/COMPARE_CONTRACT|AUDIT_CONTRACT|compare_contract|audit_contract/);
  });

  it('khoá toàn quyền vẫn so sánh được hợp đồng', async () => {
    const { ask, documentId } = await start();

    const { done } = await ask(`so sánh phiên bản hợp đồng ${documentId}`, KEYS.apiKey);

    expect(done.metadata.agentMode).toBe('COMPARE_CONTRACT_VERSIONS');
  });

  it('khách app chỉ nhận các trường app cần', async () => {
    const { ask } = await start();

    const { text, done } = await ask('Vượt đèn đỏ xe máy phạt bao nhiêu?', KEYS.appKey);

    expect(Object.keys(done).sort()).toEqual(['answer', 'citations', 'isGrounded', 'sessionId', 'verifiedSources']);
    expect(text).not.toMatch(/event: (query_condensed|citations|guided_topics)/);
  });

  it('khách app không nhận câu trả lời có trích dẫn không kiểm chứng được', async () => {
    const { ask } = await start({ ...NO_GROUNDS, fallbackTriggered: false, confidenceScore: 0.9, answer: 'Phạt theo Điều 999 Nghị định 1/2000/NĐ-CP.', unverifiedCitations: ['Điều 999'] });

    const { text } = await ask('Vượt đèn đỏ xe máy phạt bao nhiêu?', KEYS.appKey);

    expect(text).not.toContain('Điều 999');
  });

  it('khách app: tra cứu không có trích dẫn nào thì không coi là đã kiểm chứng', async () => {
    const { ask } = await start({ answer: 'Bạn bị phạt 40.000.000 đồng.', isGrounded: true, confidenceScore: 0.9, citations: [], verifiedSources: [], fallbackTriggered: false });

    const { text, done } = await ask('Vượt đèn đỏ xe máy phạt bao nhiêu?', KEYS.appKey);

    expect(done.isGrounded).toBe(false);
    expect(text).not.toContain('40.000.000');
  });

  it('khách app: câu chào không bị coi là thiếu căn cứ', async () => {
    const { ask } = await start();

    const { done } = await ask('xin chào', KEYS.appKey);

    expect(done.isGrounded).toBe(true);
  });

  it('khách app không nhận bản tóm tắt lĩnh vực như nguyên văn luật', async () => {
    const { ask } = await start();

    const app = await ask('tìm hiểu luật đất đai', KEYS.appKey);
    const full = await ask('tìm hiểu luật đất đai', KEYS.apiKey);

    expect(full.done.verifiedSources.length).toBeGreaterThan(0);
    expect(app.done.verifiedSources).toEqual([]);
  });

  const TWO_INTENTS = 'So sánh mức phạt vượt đèn đỏ giữa xe máy và ô tô';
  const UNCITED = { isGrounded: true, confidenceScore: 0.9, citations: [], verifiedSources: [], fallbackTriggered: false };

  it('câu hai ý: vế không trích dẫn không được lọt vào câu trả lời', async () => {
    const reference = 'Điều 7 Nghị định 168/2024/NĐ-CP';
    const { ask, rag } = await start((query) =>
      query.includes('ô tô')
        ? { ...UNCITED, answer: 'Ô tô bị phạt 90 triệu.' }
        : {
            ...UNCITED,
            answer: `Bị phạt theo ${reference}.`,
            citations: [{ fullReference: reference, article: 'Điều 7', docNumber: '168/2024/NĐ-CP', isVerified: true }],
          }
    );

    const { text, done } = await ask(TWO_INTENTS, KEYS.appKey);

    expect(rag.query.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(text).not.toContain('90 triệu');
    expect(done.isGrounded).toBe(false);
  });

  it('câu hai ý: cả hai vế không trích dẫn thì không lộ chữ nào của LLM', async () => {
    const { ask } = await start(() => ({ ...UNCITED, answer: 'Phạt 40.000.000 đồng.' }));

    const { text, done } = await ask(TWO_INTENTS, KEYS.appKey);

    expect(text).not.toContain('40.000.000');
    expect(done.isGrounded).toBe(false);
  });
});
