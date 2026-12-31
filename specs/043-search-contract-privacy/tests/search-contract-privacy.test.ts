import { describe, it, expect, vi, afterEach } from 'vitest';
import { createApiGateway } from '../../../src/api/gateway-factory.js';
import { ApiGatewayServer } from '../../../src/api/gateway-server.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { HybridLegalRetriever } from '../../../src/search/hybrid-retriever.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';

let server: ApiGatewayServer | undefined;

afterEach(async () => {
  await server?.stop();
  server = undefined;
});

/** Bộ tra cứu lai thật; chỉ giả dịch vụ embedding và kho vector ở biên ngoài */
async function search(query: string) {
  const embedQuery = vi.fn(async () => [0.1]);
  const rpc = vi.fn(async () => ({ data: { id: 1 }, error: null }));
  const engine = new LegalSearchEngine([]);
  server = createApiGateway({
    config: { port: 0, host: '127.0.0.1' },
    supabaseClient: { rpc } as any,
    searchEngine: engine,
    hybridRetriever: new HybridLegalRetriever(
      engine,
      { search: async () => [] } as any,
      { embedQuery } as any
    ),
  });
  await server.start();
  const res = await fetch(`http://127.0.0.1:${server.getPort()}/api/v1/search`, {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
  await res.text();
  return { status: res.status, embedQuery, rpc };
}

describe('Spec 043: đoạn dán vào ô tra cứu không ra ngoài', () => {
  it.each([
    'Điều 5. Người lao động phải đặt cọc 10 triệu đồng khi nhận việc',
    'Rà soát điều khoản giúp em: người lao động thử việc 6 tháng không đóng BHXH',
    'Xem giúp "người lao động không được nghỉ việc trước hai năm nếu không sẽ phạt"',
  ])('không gọi embedding: %s', async (query) => {
    const { status, embedQuery } = await search(query);

    expect(status).toBe(200);
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('câu hỏi thường vẫn dùng embedding', async () => {
    const { embedQuery } = await search('vượt đèn đỏ xe máy phạt bao nhiêu');

    expect(embedQuery).toHaveBeenCalledTimes(1);
  });

  it('đoạn hợp đồng kèm lời nhờ vẫn không vào hàng đợi', async () => {
    const { rpc } = await search('Rà soát điều khoản giúp em: người lao động thử việc 6 tháng không đóng BHXH');

    expect(rpc).not.toHaveBeenCalled();
  });

  it('MCP không tìm thấy thì không nói đã ghi nhận', async () => {
    const mcp = new CivicLawMcpHandler({ searchEngine: new LegalSearchEngine([]) } as any);

    const result = await mcp.callTool('search_legal_db', { query: 'vượt đèn đỏ xe máy phạt bao nhiêu' });
    const text = JSON.stringify(result);

    expect(text).toContain('chưa tìm thấy căn cứ');
    expect(text).not.toContain('ghi nhận');
  });
});
