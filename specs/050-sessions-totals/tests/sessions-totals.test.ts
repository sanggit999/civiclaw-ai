import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

/** Lần nạp đầu của thư viện giao diện rất chậm khi chạy song song cả bộ test */
const RENDER_TIMEOUT_MS = 120_000;

const adminRequire = createRequire(path.resolve('admin/package.json'));

/** Dựng SessionTotals với props cho trước, trả về chữ người dùng thấy */
async function totalsText(props: Record<string, unknown>): Promise<string> {
  const { createElement } = adminRequire('react');
  const { renderToStaticMarkup } = adminRequire('react-dom/server');
  const { SessionTotals } = await import('../../../admin/components/SessionTotals.tsx');
  const html: string = renderToStaticMarkup(
    createElement(SessionTotals, { onRetry: () => {}, ...props })
  );
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

describe('Spec 050 - tổng ở /sessions là tổng thật', () => {
  it('hiện đúng số từ /api/stats', async () => {
    const text = await totalsText({
      stats: { chatSessionsCount: 104, chatMessagesCount: 285 },
      failed: false,
    });
    expect(text).toContain('104 phiên');
    expect(text).toContain('285 tin nhắn');
    expect(text).not.toContain('Thử lại');
  }, RENDER_TIMEOUT_MS);

  it('đọc số liệu lỗi thì hiện "—" và cho thử lại', async () => {
    const text = await totalsText({ stats: null, failed: true });
    expect(text).toContain('— phiên');
    expect(text).toContain('— tin nhắn');
    expect(text).toContain('Thử lại');
  }, RENDER_TIMEOUT_MS);

  it('đang tải thì hiện "—", chưa báo lỗi', async () => {
    const text = await totalsText({ stats: null, failed: false });
    expect(text).toContain('— phiên');
    expect(text).not.toContain('Thử lại');
  }, RENDER_TIMEOUT_MS);
});
