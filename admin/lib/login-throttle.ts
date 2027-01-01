/**
 * Giới hạn số lần thử đăng nhập theo khoá (email).
 * Đếm trong RAM của một tiến trình: restart là xoá, nhiều instance thì không dùng chung.
 */

export interface ThrottleOptions {
  /** Số lượt thử trước khi khoá */
  maxAttempts: number;
  /** Thời gian khoá, cũng là thời gian nhớ các lượt sai */
  lockMs: number;
  /** Số khoá tối đa giữ trong bộ nhớ */
  maxTracked: number;
}

export const DEFAULT_THROTTLE_OPTIONS: ThrottleOptions = {
  maxAttempts: 5,
  lockMs: 15 * 60 * 1000,
  maxTracked: 10_000,
};

export interface ThrottleResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function createLoginThrottle(options: ThrottleOptions = DEFAULT_THROTTLE_OPTIONS) {
  const entries = new Map<string, { count: number; expiresAt: number }>();

  /**
   * Chỉ dọn mục hết hạn. Xoá mục còn hạn là cho kẻ bơm email rác đặt lại bộ đếm tuỳ ý.
   * Trả về số giây tới khi có chỗ, 0 nếu đã có chỗ.
   */
  function secondsUntilRoom(now: number): number {
    let earliest = Infinity;
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= now) entries.delete(key);
      else earliest = Math.min(earliest, entry.expiresAt);
    }
    return entries.size < options.maxTracked ? 0 : Math.ceil((earliest - now) / 1000);
  }

  return {
    /** Tính một lượt thử. Gọi TRƯỚC khi kiểm mật khẩu để lệnh song song không lách được */
    attempt(key: string): ThrottleResult {
      const now = Date.now();
      let entry = entries.get(key);
      if (entry && entry.expiresAt <= now) {
        entries.delete(key);
        entry = undefined;
      }
      if (entry && entry.count >= options.maxAttempts) {
        return { allowed: false, retryAfterSeconds: Math.ceil((entry.expiresAt - now) / 1000) };
      }
      if (!entry && entries.size >= options.maxTracked) {
        const wait = secondsUntilRoom(now);
        if (wait > 0) return { allowed: false, retryAfterSeconds: wait };
      }
      entries.set(key, { count: (entry?.count ?? 0) + 1, expiresAt: now + options.lockMs });
      return { allowed: true, retryAfterSeconds: 0 };
    },
    reset(key: string): void {
      entries.delete(key);
    },
  };
}
