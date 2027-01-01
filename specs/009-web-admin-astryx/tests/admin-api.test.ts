import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  fetchGatewayHealth,
  searchLaws,
  fetchUnresolvedQueries,
  updateUnresolvedQueryStatus,
  fetchSystemConfigs,
  updateSystemConfig,
  getGatewayBaseUrl,
  fetchAdminStats,
  fetchChatSessions,
  fetchChatSessionMessages,
  auditContractDirect,
} from '../../../admin/lib/api-client';

describe('Spec 009 - Web Admin API Client & Astryx Integration', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('Lát 1 & 2: Gateway Health & Fallback Resilience', () => {
    it('Lấy trạng thái Gateway thành công khi Gateway online', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: 'ok',
          uptimeSeconds: 125.4,
          timestamp: '2026-11-20T21:40:00.000Z',
          database: { connected: true, chunkCount: 4715 },
          llm: { configured: true, model: 'gemini-2.5-flash' },
        }),
      });

      const health = await fetchGatewayHealth();
      expect(health.status).toBe('ok');
      expect(health.database.connected).toBe(true);
      expect(health.database.chunkCount).toBe(4715);
      expect(health.llm.model).toBe('gemini-2.5-flash');
    });

    it('Tự động chuyển sang fallback degraded khi Gateway offline mà không làm sập UI', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Connection refused at port 3000'));

      const health = await fetchGatewayHealth();
      expect(health.status).toBe('degraded');
      expect(health.database.connected).toBe(false);
      expect(health.database.chunkCount).toBeUndefined();
      expect(health.database.error).toContain('Connection refused');
    });
  });

  describe('Lát 3: Laws Browser Tra Cứu 4.715 Chunks', () => {
    it('Gọi API Gateway POST /search với query và domain hợp lệ', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          query: 'nồng độ cồn',
          domain: 'Giao thông',
          total: 1,
          results: [
            {
              id: 'chunk-100-d5',
              document_number: '100/2019/NĐ-CP',
              article_number: 'Điều 5',
              clause_number: 'Khoản 8',
              title: 'Xử phạt vi phạm nồng độ cồn',
              domain: 'Giao thông',
              content: 'Phạt tiền từ 30.000.000 đến 40.000.000 đồng...',
              score: 0.94,
              similarity: 0.94,
            },
          ],
        }),
      });

      const response = await searchLaws('nồng độ cồn', 'Giao thông', 5);
      expect(response.total).toBe(1);
      expect(response.results[0].document_number).toBe('100/2019/NĐ-CP');
      expect(response.results[0].article_number).toBe('Điều 5');
    });

    it('Gateway chưa phản hồi thì báo lỗi, không có kết quả thay thế (spec 048)', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

      const response = await searchLaws('sa thải', 'Lao động');
      expect(response.results).toEqual([]);
      expect(response.errorMessage).toBeDefined();
    });
  });

  describe('Lát 4: Knowledge Gaps & Cấu Hình Động', () => {
    it('Truy xuất và cập nhật trạng thái câu hỏi chưa giải quyết', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify([{ id: '1', query_text: 'câu hỏi', hit_count: 2, status: 'unreviewed' }]), { headers: { 'content-type': 'application/json' } })
      );
      const gaps = await fetchUnresolvedQueries();
      expect(gaps[0].hit_count).toBe(2);

      const updateRes = await updateUnresolvedQueryStatus('gap-001', 'resolved');
      expect(updateRes.success).toBe(true);
      expect(updateRes.status).toBe('resolved');
    });

    it('Đọc cấu hình, đọc lỗi thì ném lỗi', async () => {
      global.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify([{ key: 'confidence_threshold', value: 0.65 }]), { headers: { 'content-type': 'application/json' } })
      );
      const configs = await fetchSystemConfigs();
      expect(configs[0].key).toBe('confidence_threshold');

      global.fetch = vi.fn().mockRejectedValue(new Error('offline'));
      await expect(fetchSystemConfigs()).rejects.toThrow();
    });
  });

  describe('Lát 5: Admin Stats, Chat Sessions Audit & Contract Testbed', () => {
    it('Không đọc được thống kê, phiên chat thì ném lỗi (spec 048)', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('offline'));
      await expect(fetchAdminStats()).rejects.toThrow();
      await expect(fetchChatSessions()).rejects.toThrow();
      await expect(fetchChatSessionMessages('sess-001')).rejects.toThrow();
    });

    it('Mất Gateway thì kiểm toán hợp đồng chỉ báo lỗi (spec 048)', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Offline test'));
      const report = await auditContractDirect('Hợp đồng thuê nhà đặt cọc 10 triệu...', 'RENTAL');
      expect(report.findings).toEqual([]);
      expect(report.errorMessage).toBeDefined();
    });
  });

  describe('Đường thành công của ghi cấu hình và đọc thống kê', () => {
    const json = (body: unknown) =>
      vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));

    it('updateSystemConfig và fetchAdminStats trả đúng phản hồi của route', async () => {
      global.fetch = json({ success: true, key: 'confidence_threshold', value: 0.75 });
      expect((await updateSystemConfig('confidence_threshold', 0.75)).value).toBe(0.75);

      global.fetch = json({ legalChunksCount: 7, groundedRatioPercent: null });
      expect((await fetchAdminStats()).legalChunksCount).toBe(7);
    });
  });

  describe('Chính sách Chống Hardcode (Anti-Hardcode)', () => {
    it('Sử dụng cổng mặc định hoặc biến môi trường NEXT_PUBLIC_API_GATEWAY_URL an toàn', () => {
      const prevEnv = process.env.NEXT_PUBLIC_API_GATEWAY_URL;
      delete process.env.NEXT_PUBLIC_API_GATEWAY_URL;

      const defaultUrl = getGatewayBaseUrl();
      expect(defaultUrl).toBe('http://localhost:3001');

      process.env.NEXT_PUBLIC_API_GATEWAY_URL = 'http://api.civiclaw.vn:8080';
      const customUrl = getGatewayBaseUrl();
      expect(customUrl).toBe('http://api.civiclaw.vn:8080');

      if (prevEnv) {
        process.env.NEXT_PUBLIC_API_GATEWAY_URL = prevEnv;
      } else {
        delete process.env.NEXT_PUBLIC_API_GATEWAY_URL;
      }
    });
  });
});
