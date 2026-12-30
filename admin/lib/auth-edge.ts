import type { AdminAuthConfig, AdminSessionPayload, RouteAccessDecision } from './auth-types';
import { DEFAULT_AUTH_CONFIG } from './auth-types';

/**
 * Giải mã chuỗi Base64URL an toàn trên Edge runtime (dùng built-in atob, không cần Buffer hay Node crypto)
 */
export function decodeBase64Url(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return atob(base64);
}

/**
 * Kiểm chữ ký HMAC SHA-256 của session token bằng Web Crypto (chạy được trên Edge runtime)
 */
export async function verifyTokenSignature(token: string, secret: string): Promise<boolean> {
  const [payload, signature, extra] = token.split('.');
  if (!secret || !payload || !signature || extra !== undefined) return false;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signatureBytes = Uint8Array.from(decodeBase64Url(signature), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify('HMAC', key, signatureBytes, encoder.encode(payload));
  } catch {
    // Chữ ký không phải base64 hợp lệ
    return false;
  }
}

/** Gốc giả để phân giải đường dẫn tương đối; chỉ dùng so sánh origin */
const REDIRECT_BASE = 'http://internal.invalid';

/**
 * Chỉ cho chuyển hướng tới đường dẫn nội bộ (chống open redirect và `javascript:`)
 */
export function safeRedirectPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.includes('\\')) return '/';

  let url: URL;
  try {
    url = new URL(raw, REDIRECT_BASE);
  } catch {
    return '/'; // vd "//" không phân giải được
  }
  // Trình duyệt bỏ tab/xuống dòng và gộp "/./", nên kiểm trên kết quả đã phân giải
  if (url.origin !== REDIRECT_BASE || url.pathname.startsWith('//')) return '/';
  return url.pathname + url.search + url.hash;
}

/**
 * Trích xuất và kiểm tra sơ bộ hạn dùng của Session Token trên Edge Runtime
 */
export function extractSessionPayload(token: string | null): AdminSessionPayload | null {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  try {
    const jsonStr = decodeBase64Url(parts[0]);
    const payload = JSON.parse(jsonStr) as AdminSessionPayload;

    // Kiểm tra thời hạn hiệu lực
    if (payload.expiresAt && payload.expiresAt < Date.now()) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

/**
 * Quyết định phân luồng truy cập Route (Route Protection Logic)
 * Chạy an toàn 100% trên Next.js Edge Runtime Middleware và Browser
 */
export function resolveRouteAccess(
  pathname: string,
  token: string | null,
  config: AdminAuthConfig = DEFAULT_AUTH_CONFIG
): RouteAccessDecision {
  // Cho phép bỏ qua các tài nguyên tĩnh, API xác thực và Gateway proxy
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/gateway') ||
    pathname === '/favicon.ico' ||
    pathname.endsWith('.css') ||
    pathname.endsWith('.js') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.svg') ||
    pathname.endsWith('.ico')
  ) {
    return { action: 'allow' };
  }

  const payload = extractSessionPayload(token);
  const isValidSession = Boolean(payload);

  // Khi đang ở trang /login
  if (pathname === '/login') {
    if (isValidSession) {
      return { action: 'redirect', destination: '/' };
    }
    return { action: 'allow' };
  }

  // Đối với mọi trang admin nội bộ khác
  if (!isValidSession) {
    const encodedRedirect = encodeURIComponent(pathname);
    return { action: 'redirect', destination: `/login?redirect=${encodedRedirect}` };
  }

  return { action: 'allow' };
}
