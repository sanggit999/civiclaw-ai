import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken } from '@/lib/auth-service';
import { DEFAULT_AUTH_CONFIG } from '@/lib/auth-types';

const DEFAULT_GATEWAY_URL = 'http://localhost:3001';

function getUpstreamBaseUrl(): string {
  return (
    process.env.API_GATEWAY_URL ||
    process.env.NEXT_PUBLIC_API_GATEWAY_URL ||
    DEFAULT_GATEWAY_URL
  ).replace(/\/+$/, '');
}

async function proxyGatewayRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const token = request.cookies.get(DEFAULT_AUTH_CONFIG.sessionCookieName)?.value;
  if (!token || !verifySessionToken(token)) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Phiên đăng nhập quản trị không hợp lệ hoặc đã hết hạn.',
          statusCode: 401,
        },
      },
      { status: 401 }
    );
  }

  const { path } = await context.params;
  const rawSegments = path || [];
  const SAFE_SEGMENT_REGEX = /^[a-zA-Z0-9_-]+$/;
  if (
    rawSegments.length === 0 ||
    rawSegments.some((seg) => !seg || !SAFE_SEGMENT_REGEX.test(seg))
  ) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'BAD_REQUEST',
          message: 'Đường dẫn proxy tới API Gateway không hợp lệ.',
          statusCode: 400,
        },
      },
      { status: 400 }
    );
  }

  const cleanSegments = rawSegments.join('/');
  const upstreamBase = getUpstreamBaseUrl();
  const parsedBase = new URL(upstreamBase);
  const parsedTarget = new URL(`${upstreamBase}/api/v1/${cleanSegments}${request.nextUrl.search}`);
  if (parsedTarget.origin !== parsedBase.origin || !parsedTarget.pathname.startsWith('/api/v1/')) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'BAD_REQUEST',
          message: 'URL đích của proxy vượt ra ngoài phạm vi /api/v1/.',
          statusCode: 400,
        },
      },
      { status: 400 }
    );
  }
  const targetUrl = parsedTarget.toString();

  const forwardHeaders = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) forwardHeaders.set('content-type', contentType);
  const accept = request.headers.get('accept');
  if (accept) forwardHeaders.set('accept', accept);
  const requestId = request.headers.get('x-request-id');
  if (requestId) forwardHeaders.set('x-request-id', requestId);

  // Gắn credentials ở phía Server Next.js (tuyệt đối không lộ xuống Browser)
  if (process.env.GATEWAY_API_KEY) {
    forwardHeaders.set('x-api-key', process.env.GATEWAY_API_KEY);
  }
  if (process.env.GATEWAY_ADMIN_SECRET) {
    forwardHeaders.set('x-admin-token', process.env.GATEWAY_ADMIN_SECRET);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const rawBody = hasBody ? await request.text() : undefined;
  const body = rawBody ? rawBody : undefined;

  try {
    const upstreamRes = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      signal: request.signal,
    });

    const responseHeaders = new Headers();
    for (const h of [
      'content-type',
      'cache-control',
      'x-accel-buffering',
      'x-request-id',
      'x-ratelimit-limit',
      'x-ratelimit-remaining',
      'retry-after',
    ]) {
      const val = upstreamRes.headers.get(h);
      if (val) responseHeaders.set(h, val);
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'GATEWAY_UNREACHABLE',
          message:
            err instanceof Error
              ? `Không thể kết nối tới Central API Gateway: ${err.message}`
              : 'Không thể kết nối tới Central API Gateway.',
          statusCode: 502,
        },
      },
      { status: 502 }
    );
  }
}

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  return proxyGatewayRequest(req, ctx);
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  return proxyGatewayRequest(req, ctx);
}

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  return proxyGatewayRequest(req, ctx);
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> }
) {
  return proxyGatewayRequest(req, ctx);
}
