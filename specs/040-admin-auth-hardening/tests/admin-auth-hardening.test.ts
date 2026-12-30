import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from '../../../admin/node_modules/next/server.js';

const supabase = vi.hoisted(() => ({ client: null as any }));
vi.mock('../../../admin/lib/supabase-server', () => ({
  getSupabaseServerClient: () => supabase.client,
  createSupabaseServerClient: () => supabase.client,
}));

const SECRET_DETAIL = 'connect ECONNREFUSED db.internal:5432';
const ADMIN_ENV = ['ADMIN_SESSION_SECRET', 'ADMIN_DEFAULT_EMAIL', 'ADMIN_DEFAULT_PASSWORD'];
const USER = { id: 'u1', email: 'a@example.test', role: 'superadmin' as const, fullName: 'A' };

// Cấu hình đọc env lúc nạp module, nên mỗi kịch bản nạp lại từ đầu
async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const name of ADMIN_ENV) vi.stubEnv(name, env[name] ?? '');
  return {
    middleware: (await import('../../../admin/middleware.js')).middleware,
    auth: await import('../../../admin/lib/auth-service.js'),
  };
}

const request = (path: string, token?: string) =>
  new NextRequest(`http://localhost:3000${path}`, {
    headers: token ? { cookie: `admin_session=${token}` } : {},
  });

const forged = (signature: string) =>
  `${Buffer.from(JSON.stringify({ expiresAt: Date.now() + 60_000 })).toString('base64url')}.${signature}`;

const env = { ADMIN_SESSION_SECRET: 'test-secret-040' };

afterEach(() => {
  supabase.client = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('Spec 040: xác thực web quản trị', () => {
  it.each(['/api/configs', '/api/gaps', '/api/sessions', '/api/stats'])(
    '%s: cookie giả hoặc không có cookie nhận 401',
    async (path) => {
      const { middleware } = await load(env);

      for (const token of [undefined, forged('x'), forged('!!!'), 'rac']) {
        const res = await middleware(request(path, token));
        expect(res.status).toBe(401);
      }
    }
  );

  it('phiên ký đúng được qua; hết hạn hoặc ký bằng khoá khác bị từ chối', async () => {
    const { middleware, auth } = await load(env);
    const config = (await import('../../../admin/lib/auth-types.js')).DEFAULT_AUTH_CONFIG;

    const valid = auth.createSessionToken(USER);
    const expired = auth.createSessionToken(USER, { ...config, sessionDurationSeconds: -60 });
    const otherKey = auth.createSessionToken(USER, { ...config, secretKey: 'other' });

    expect((await middleware(request('/api/configs', valid))).status).toBe(200);
    expect((await middleware(request('/api/configs', expired))).status).toBe(401);
    expect((await middleware(request('/api/configs', otherKey))).status).toBe(401);
  });

  it('trang không có phiên hợp lệ chuyển về /login; /api/auth vẫn mở', async () => {
    const { middleware } = await load(env);

    const page = await middleware(request('/configs', forged('x')));
    expect(page.headers.get('location')).toContain('/login');
    expect((await middleware(request('/api/auth/login'))).status).toBe(200);
  });

  it('thiếu biến ADMIN_*: mật khẩu mặc định cũ và phiên đều bị từ chối', async () => {
    const { middleware, auth } = await load({});

    const login = await auth.verifyAdminCredentials({ email: 'admin@civiclaw.vn', password: 'CivicLaw@2026' });

    expect(login.success).toBe(false);
    expect(login.error).toContain('chưa được cấu hình');
    expect(() => auth.createSessionToken(USER)).toThrow();
    expect((await middleware(request('/api/configs', forged('x')))).status).toBe(401);
  });

  it('có khoá nhưng không đặt tài khoản dự phòng: tắt tài khoản dự phòng', async () => {
    const { auth } = await load(env);

    const login = await auth.verifyAdminCredentials({ email: 'admin@civiclaw.vn', password: 'CivicLaw@2026' });

    expect(login.success).toBe(false);
  });

  it.each([
    [{ role: 'superadmin' }, {}, true],
    [{}, { role: 'superadmin' }, false],
    [{ role: 'user' }, {}, false],
  ])('Supabase app_metadata %o, user_metadata %o: vào được = %s', async (app_metadata, user_metadata, ok) => {
    const { auth } = await load(env);
    supabase.client = {
      auth: {
        signInWithPassword: async () => ({
          data: { user: { id: 'u', email: 'u@example.test', app_metadata, user_metadata } },
          error: null,
        }),
      },
    };

    const login = await auth.verifyAdminCredentials({ email: 'u@example.test', password: 'p' });

    expect(login.success).toBe(ok);
  });

  it.each([
    ['configs', 'GET', undefined],
    ['configs', 'PUT', { key: 'confidence_threshold', value: 0.7 }],
    ['gaps', 'GET', undefined],
    ['gaps', 'PATCH', { id: '1', status: 'resolved' }],
  ])('%s %s: lỗi DB không lộ thông báo gốc', async (route, method, body) => {
    await load(env);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failed = { data: null, error: { message: SECRET_DETAIL } };
    supabase.client = {
      from: () => ({
        select: () => ({ order: async () => failed }),
        upsert: async () => failed,
        update: () => ({ eq: async () => failed }),
      }),
    };

    const handlers: any = await import(`../../../admin/app/api/${route}/route.ts`);
    const res = await handlers[method](
      new Request('http://localhost:3000', { method, body: body && JSON.stringify(body) })
    );
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(text).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(log.mock.calls)).toContain(SECRET_DETAIL);
  });

  it('proxy không tới được gateway: 502 không lộ thông báo gốc', async () => {
    const { auth } = await load(env);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(SECRET_DETAIL));
    const proxy = await import('../../../admin/app/api/gateway/[...path]/route.js');

    const res = await proxy.GET(request('/api/gateway/api/v1/health', auth.createSessionToken(USER)), {
      params: Promise.resolve({ path: ['api', 'v1', 'health'] }),
    } as any);

    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('ECONNREFUSED');
  });
});
