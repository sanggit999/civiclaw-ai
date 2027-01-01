import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fetchGatewayHealth } from '../../../admin/lib/api-client';

/** Lần nạp đầu của thư viện giao diện rất chậm khi chạy song song cả bộ test */
const RENDER_TIMEOUT_MS = 120_000;

const adminRequire = createRequire(path.resolve('admin/package.json'));

/** Chữ người dùng thấy ở lần dựng đầu tiên (chưa tải xong gì), bỏ thẻ và style */
function visibleText(element: unknown): string {
  const { renderToStaticMarkup } = adminRequire('react-dom/server');
  return renderToStaticMarkup(element).replace(/<[^>]+>/g, ' ');
}

const STATIC_CLAIMS = /99\.9|100%|Zero Bịa đặt|Google DeepMind|Online|phút trước|giờ trước|Live Stream|768d|7 Luật|Superadmin|admin@civiclaw/;

describe('Spec 049 - Dashboard và header không hiện số viết cứng', () => {
  it('Dashboard lần dựng đầu', async () => {
    const { createElement } = adminRequire('react');
    const page = await import('../../../admin/app/page.tsx');
    const text = visibleText(createElement(page.default));
    expect(text).not.toMatch(STATIC_CLAIMS);
    expect(text).not.toMatch(/Ready|Agentic|Streaming|DEGRADED/);
  }, RENDER_TIMEOUT_MS);

  it('Header lần dựng đầu: không "Online", không người dùng bịa', async () => {
    const { createElement } = adminRequire('react');
    const { AppRouterContext } = adminRequire('next/dist/shared/lib/app-router-context.shared-runtime');
    const { AdminShell } = await import('../../../admin/components/AdminShell.tsx');
    const shell = createElement(AdminShell, null, createElement('div'));
    const text = visibleText(createElement(AppRouterContext.Provider, { value: {} }, shell));
    expect(text).not.toMatch(STATIC_CLAIMS);
    expect(text).toContain('Đang kiểm tra');
  }, RENDER_TIMEOUT_MS);
});

describe('Spec 049 - số đo thật', () => {
  it.each([
    [42, '42 giây'],
    [125, '2 phút'],
    [7500, '2 giờ 5 phút'],
  ])('formatUptime(%i) = %s', async (seconds, expected) => {
    const { formatUptime } = await import('../../../admin/lib/format-uptime');
    expect(formatUptime(seconds)).toBe(expected);
  });

  it('health: không gọi được gateway thì đánh dấu unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect((await fetchGatewayHealth()).unreachable).toBe(true);
    vi.unstubAllGlobals();
  });

  it('stats: tỷ lệ có căn cứ chỉ tính câu trả lời của trợ lý', async () => {
    // 1 câu hỏi (mặc định is_grounded = true) + 1 câu trả lời không có căn cứ
    const rows: Record<string, Array<Record<string, unknown>>> = {
      chat_messages: [
        { role: 'user', is_grounded: true },
        { role: 'assistant', is_grounded: false },
      ],
    };
    vi.doMock('@/lib/supabase-server', () => ({
      getSupabaseServerClient: () => ({
        from: (table: string) => {
          let matched = rows[table] ?? [];
          const builder = {
            select: () => builder,
            eq: (column: string, value: unknown) => {
              matched = matched.filter((r) => r[column] === value);
              return builder;
            },
            then: (resolve: (r: unknown) => unknown) => resolve({ count: matched.length, error: null }),
          };
          return builder;
        },
      }),
    }));
    const { GET } = await import('../../../admin/app/api/stats/route.ts');
    const body = await (await GET()).json();
    expect(body.groundedRatioPercent).toBe(0);
    expect(body.chatMessagesCount).toBe(2);
    vi.doUnmock('@/lib/supabase-server');
  });
});

describe('Spec 049 - sau review', () => {
  it('Dashboard chưa có số liệu thì không vẽ thanh tiến trình, không tự nhận "Real-time Live"', async () => {
    const { createElement } = adminRequire('react');
    const { renderToStaticMarkup } = adminRequire('react-dom/server');
    const page = await import('../../../admin/app/page.tsx');
    const html: string = renderToStaticMarkup(createElement(page.default));
    expect(html).not.toContain('role="progressbar"');
    expect(html).not.toMatch(/Real-time Live|thời gian thực|Thời gian thực/);
  }, RENDER_TIMEOUT_MS);
});
