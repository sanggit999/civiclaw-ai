import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { resolveRouteAccess, verifyTokenSignature } from './lib/auth-edge';
import { DEFAULT_AUTH_CONFIG } from './lib/auth-types';

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const cookie = request.cookies.get(DEFAULT_AUTH_CONFIG.sessionCookieName)?.value;
  // Cookie sai chữ ký coi như không có phiên
  const token =
    cookie && (await verifyTokenSignature(cookie, DEFAULT_AUTH_CONFIG.secretKey)) ? cookie : null;

  const decision = resolveRouteAccess(pathname, token);

  if (decision.action === 'redirect' && decision.destination) {
    // API trả 401 thay vì chuyển trang
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Phiên đăng nhập không hợp lệ.' }, { status: 401 });
    }

    const url = request.nextUrl.clone();

    if (decision.destination.startsWith('/login?redirect=')) {
      url.pathname = '/login';
      const redirectParam = decodeURIComponent(decision.destination.split('=')[1] || '/');
      url.searchParams.set('redirect', redirectParam);
    } else {
      url.pathname = decision.destination;
      url.search = '';
    }

    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
