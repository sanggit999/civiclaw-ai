import { describe, it, expect, vi, afterEach } from 'vitest';
import { safeRedirectPath } from '../../../admin/lib/auth-edge.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Spec 040: đăng nhập không làm đổi client dữ liệu, chuyển hướng an toàn', () => {
  it.each([{ role: 'superadmin' }, {}])(
    'sau khi đăng nhập (app_metadata %o), truy vấn vẫn dùng service role key',
    async (app_metadata) => {
      vi.resetModules();
      vi.stubEnv('SUPABASE_URL', 'http://supabase.test');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
      vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
      vi.stubEnv('ADMIN_SESSION_SECRET', 'test-secret-040');
      const queryKeys: string[] = [];
      // Chỉ giả lập mạng; supabase-js thật
      vi.stubGlobal('fetch', async (url: unknown, init: RequestInit) => {
        const json = (body: unknown) =>
          new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
        if (String(url).includes('/auth/v1/token')) {
          return json({
            access_token: 'user-jwt',
            refresh_token: 'r',
            token_type: 'bearer',
            expires_in: 3600,
            user: { id: 'u', email: 'u@example.test', app_metadata, user_metadata: {} },
          });
        }
        queryKeys.push(new Headers(init.headers).get('authorization') ?? '');
        return json([]);
      });

      const auth = await import('../../../admin/lib/auth-service.js');
      const { getSupabaseServerClient } = await import('../../../admin/lib/supabase-server.js');
      await getSupabaseServerClient()!.from('system_configs').select('*');
      await auth.verifyAdminCredentials({ email: 'u@example.test', password: 'p' });
      await getSupabaseServerClient()!.from('system_configs').select('*');

      expect(queryKeys).toEqual(['Bearer service-key', 'Bearer service-key']);
    }
  );

  it.each([
    '//evil.example',
    '//',
    '////',
    '/\\evil.example',
    '/\t/evil.example',
    '/.//evil.example',
    'https://evil.example',
    'javascript:alert(1)',
    '',
    null,
  ])('chuyển hướng %j bị đưa về trang chủ', (raw) => {
    expect(safeRedirectPath(raw)).toBe('/');
  });

  it('giữ đường dẫn nội bộ', () => {
    expect(safeRedirectPath('/configs?tab=1')).toBe('/configs?tab=1');
  });
});
