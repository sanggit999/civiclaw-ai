import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.hoisted(() => {
  process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
  process.env.ADMIN_DEFAULT_EMAIL = 'admin@example.test';
  process.env.ADMIN_DEFAULT_PASSWORD = 'Test-Only-Password-1';
});

// Biên ngoài: không có Supabase, chỉ còn tài khoản cấu hình
vi.mock('../../../admin/lib/supabase-server', () => ({ createSupabaseServerClient: () => null }));

const EMAIL = 'admin@example.test';
const PASSWORD = 'Test-Only-Password-1';
const LOCK_MS = 15 * 60 * 1000;

type Route = (request: Request) => Promise<Response>;
let login: Route;

beforeEach(async () => {
  vi.resetModules(); // bộ đếm mới cho mỗi test
  vi.useFakeTimers({ toFake: ['Date'] });
  login = (await import('../../../admin/app/api/auth/login/route')).POST;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const send = (email: unknown, password: unknown = 'wrong') =>
  login(
    new Request('http://test/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
  );

async function failTimes(count: number, email = EMAIL) {
  for (let i = 0; i < count; i++) await send(email);
}

describe('Spec 052 - giới hạn đăng nhập', () => {
  it('sai 5 lần thì lần 6 bị khoá, kể cả mật khẩu đúng', async () => {
    await failTimes(5);
    const res = await send(EMAIL, PASSWORD);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe(String(LOCK_MS / 1000));
    expect((await res.json()).error).toBe('Thử sai quá nhiều lần. Thử lại sau 15 phút.');
  });

  it('qua 15 phút thì đăng nhập được, gõ thêm khi đang khoá không kéo dài khoá', async () => {
    await failTimes(5);
    vi.setSystemTime(Date.now() + LOCK_MS / 2);
    await send(EMAIL);
    vi.setSystemTime(Date.now() + LOCK_MS / 2 + 1000);
    expect((await send(EMAIL, PASSWORD)).status).toBe(200);
  });

  it('đăng nhập đúng thì xoá bộ đếm', async () => {
    await failTimes(4);
    expect((await send(EMAIL, PASSWORD)).status).toBe(200);
    await failTimes(4);
    expect((await send(EMAIL, PASSWORD)).status).toBe(200);
  });

  it('20 lệnh sai cùng lúc: nhiều nhất 5 lệnh được kiểm mật khẩu', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => send(EMAIL)));
    expect(results.filter((r) => r.status === 401)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(15);
  });

  it('hoa/thường và khoảng trắng tính chung một bộ đếm', async () => {
    await failTimes(5, '  ADMIN@Example.Test ');
    expect((await send(EMAIL, PASSWORD)).status).toBe(429);
  });

  it('email lạ và email thật nhận cùng câu trả lời', async () => {
    const real = await send(EMAIL);
    const unknown = await send('stranger@example.test');
    expect(await unknown.json()).toEqual(await real.json());
    await failTimes(4, 'stranger@example.test');
    expect((await send('stranger@example.test')).status).toBe(429);
  });

  it('email không phải chuỗi hoặc dài bất thường thì 400', async () => {
    expect((await send(['a'])).status).toBe(400);
    expect((await send(`${'a'.repeat(300)}@example.test`)).status).toBe(400);
  });

  it('bơm đầy bộ nhớ không đẩy được mục nào còn hạn: đang đoán dở hay đang khoá', async () => {
    const { createLoginThrottle } = await import('../../../admin/lib/login-throttle');
    const throttle = createLoginThrottle({ maxAttempts: 5, lockMs: LOCK_MS, maxTracked: 3 });
    const allowedFor = (key: string, times: number) =>
      Array.from({ length: times }, () => throttle.attempt(key)).filter((r) => r.allowed).length;

    allowedFor('junk-1', 5);
    allowedFor('junk-2', 5);
    let guesses = allowedFor('victim', 4);
    // Lặp mẫu tấn công: một email rác mới rồi đoán tiếp
    for (let round = 0; round < 10; round++) {
      allowedFor(`new-${round}`, 1);
      guesses += allowedFor('victim', 4);
    }
    expect(guesses).toBe(5);
  });

  it('đầy bộ nhớ thì từ chối email mới, hết hạn lại nhận', async () => {
    const { createLoginThrottle } = await import('../../../admin/lib/login-throttle');
    const throttle = createLoginThrottle({ maxAttempts: 5, lockMs: LOCK_MS, maxTracked: 2 });
    throttle.attempt('a');
    throttle.attempt('b');
    expect(throttle.attempt('c')).toEqual({ allowed: false, retryAfterSeconds: LOCK_MS / 1000 });
    vi.setSystemTime(Date.now() + LOCK_MS);
    expect(throttle.attempt('c').allowed).toBe(true);
  });

  it('email có ký tự ngoài ASCII thì 400, không tạo bộ đếm riêng', async () => {
    const res = await send('adm\u0130n@example.test');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('Email không hợp lệ');
  });

  it('giao diện nhận đúng câu lỗi của server, không phải "HTTP 429"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: false, error: 'Câu của server' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    const { loginAdmin } = await import('../../../admin/lib/api-client');
    await expect(loginAdmin({ email: EMAIL, password: 'x' })).resolves.toEqual({
      success: false,
      error: 'Câu của server',
    });
  });
});
