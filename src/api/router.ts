import { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { GatewayConfig, InvalidJsonError, RouteHandler, sendError, sendInternalError } from './types.js';
import { GatewaySecurityGuard, SECURITY_RESPONSE_HEADERS } from './security-middleware.js';

interface RouteEntry {
  method: string;
  path: string;
  handler: RouteHandler;
}

/**
 * Bộ Điều Hướng HTTP (Lightweight Native Router)
 * Hỗ trợ tra cứu nhanh, xử lý CORS Whitelist, Security Headers, Rate Limiting, Auth, Request ID và xử lý lỗi chuẩn.
 */
export class HttpRouter {
  private routes: RouteEntry[] = [];
  private securityGuard: GatewaySecurityGuard;

  constructor(config?: Partial<GatewayConfig>) {
    this.securityGuard = new GatewaySecurityGuard({
      ...(config?.security || {}),
      corsOrigins: config?.security?.corsOrigins ?? config?.corsOrigins ?? ['*'],
    });
  }

  /**
   * Đăng ký một route mới
   */
  register(method: string, path: string, handler: RouteHandler): void {
    const normalizedPath = this.normalizePath(path);
    this.routes.push({
      method: method.toUpperCase(),
      path: normalizedPath,
      handler,
    });
  }

  /**
   * Chuẩn hóa đường dẫn: bỏ query string và loại bỏ trailing slash thừa
   */
  private normalizePath(rawPath: string): string {
    let clean = (rawPath || '/').split('?')[0];
    if (clean.length > 1 && clean.endsWith('/')) {
      clean = clean.slice(0, -1);
    }
    return clean;
  }

  /**
   * Tìm kiếm handler tương ứng với method và path
   */
  lookup(method: string, path: string): RouteHandler | null {
    const cleanMethod = method.toUpperCase();
    const cleanPath = this.normalizePath(path);

    const match = this.routes.find(
      (r) => r.method === cleanMethod && r.path === cleanPath
    );

    return match ? match.handler : null;
  }

  private applyCorsHeaders(res: ServerResponse, corsHeaders: Record<string, string>): void {
    if (typeof res.setHeader === 'function') {
      for (const [k, v] of Object.entries(corsHeaders)) {
        res.setHeader(k, v);
      }
    }
  }

  /**
   * Xử lý request HTTP đến
   */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reqHeaders = req.headers || {};
    const origin = typeof reqHeaders.origin === 'string' ? reqHeaders.origin : undefined;
    const allowedOrigin = this.securityGuard.resolveCorsOrigin(origin);

    // Gán mã định danh phân tích truy vết (Correlation ID)
    const requestId = (reqHeaders['x-request-id'] as string) || randomUUID();

    // Thiết lập CORS + Security Headers chuẩn OWASP
    const baseHeaders: Record<string, string> = {
      ...SECURITY_RESPONSE_HEADERS,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':
        'Content-Type, Authorization, Accept, X-Request-Id, X-Api-Key, X-Admin-Token',
      'Access-Control-Expose-Headers':
        'X-Request-Id, Content-Length, X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After',
      'Access-Control-Max-Age': '86400',
      'X-Request-Id': requestId,
    };
    if (allowedOrigin) {
      baseHeaders['Access-Control-Allow-Origin'] = allowedOrigin;
      if (allowedOrigin !== '*') {
        baseHeaders.Vary = 'Origin';
      }
    }

    // 1. Xử lý CORS Preflight (OPTIONS)
    if (req.method === 'OPTIONS') {
      res.writeHead(204, baseHeaders);
      res.end();
      return;
    }

    const rawUrl = req.url || '/';
    const cleanPath = this.normalizePath(rawUrl);

    this.applyCorsHeaders(res, baseHeaders);

    // 2. Kiểm tra Rate Limiting (nếu bật)
    const rateCheck = this.securityGuard.checkRateLimit(req, cleanPath);
    if (rateCheck) {
      this.applyCorsHeaders(res, {
        'X-RateLimit-Limit': String(rateCheck.limit),
        'X-RateLimit-Remaining': String(rateCheck.remaining),
      });
      if (!rateCheck.allowed) {
        this.applyCorsHeaders(res, { 'Retry-After': String(rateCheck.retryAfterSeconds) });
        sendError(
          res,
          429,
          'RATE_LIMITED',
          `Vượt quá giới hạn tần suất yêu cầu (${rateCheck.limit} requests). Vui lòng thử lại sau ${rateCheck.retryAfterSeconds} giây.`
        );
        return;
      }
    }

    // 3. Kiểm tra Xác thực API Key / Admin Token (nếu cấu hình)
    const authCheck = this.securityGuard.checkAuth(req, cleanPath);
    if (!authCheck.allowed) {
      const status = authCheck.status ?? 401;
      sendError(
        res,
        status,
        status === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
        authCheck.reason || 'Không có quyền truy cập API Gateway.'
      );
      return;
    }

    // 4. Tra cứu route
    const handler = this.lookup(req.method || 'GET', cleanPath);

    if (!handler) {
      sendError(res, 404, 'NOT_FOUND', `Không tìm thấy endpoint: ${req.method} ${cleanPath}`);
      return;
    }

    try {
      await handler(req, res);
    } catch (err: unknown) {
      if (res.headersSent) {
        console.error(`[HttpRouter Error] [${requestId}] ${req.method} ${cleanPath}:`, err);
      } else if (err instanceof InvalidJsonError) {
        sendError(res, 400, 'BAD_REQUEST', 'Payload JSON không hợp lệ.');
      } else {
        sendInternalError(res, 'INTERNAL_SERVER_ERROR', err);
      }
    }
  }
}
