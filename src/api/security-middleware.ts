import { createHash, timingSafeEqual } from 'node:crypto';
import { IncomingMessage } from 'node:http';

export interface GatewaySecurityOptions {
  apiKey?: string;
  adminSecret?: string;
  /** Khoá nhúng trong app mobile: chỉ gọi được `appRoutes` */
  appKey?: string;
  corsOrigins?: string[];
  enableRateLimit?: boolean;
  rateLimitWindowMs?: number;
  rateLimitMaxRequests?: number;
  expensiveRouteMaxRequests?: number;
  expensivePaths?: string[];
  publicPaths?: string[];
  trustProxy?: boolean;
  nowFn?: () => number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface AuthCheckResult {
  allowed: boolean;
  reason?: string;
  status?: 401 | 403;
}

export const DEFAULT_GATEWAY_SECURITY_OPTIONS = {
  rateLimitWindowMs: 60_000,
  rateLimitMaxRequests: 120,
  expensiveRouteMaxRequests: 30,
  expensivePaths: ['/api/v1/chat', '/api/v1/chat/stream', '/api/v1/contracts/audit'],
  publicPaths: ['/api/v1/health', '/api/v1/domains'],
  maxTrackedBuckets: 5000,
  appRoutes: [
    'POST /api/v1/chat/stream',
    'POST /api/v1/search',
    'GET /api/v1/domains',
    'GET /api/v1/health',
  ],
} as const;

/** Request đã xác thực bằng khoá app; controller dựa vào đây để siết đầu vào */
const appClientRequests = new WeakSet<IncomingMessage>();

export function isAppClient(req: IncomingMessage): boolean {
  return appClientRequests.has(req);
}

export const SECURITY_RESPONSE_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
};

/**
 * So sánh token an toàn theo hằng số thời gian (chống timing side-channel attack)
 */
export function timingSafeTokenEqual(provided: unknown, expected: string): boolean {
  if (typeof provided !== 'string' || !provided || !expected) return false;
  const hashA = createHash('sha256').update(provided, 'utf8').digest();
  const hashB = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

/**
 * Đọc biến môi trường danh sách CORS Origins (phân cách bằng dấu phẩy)
 */
export function parseCorsOriginsEnv(raw?: string): string[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const list = raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
}

export function buildGatewaySecurityOptionsFromEnv(
  env: Record<string, string | undefined> = process.env
): GatewaySecurityOptions {
  const windowMs = Number(env.GATEWAY_RATE_LIMIT_WINDOW_MS);
  const maxReq = Number(env.GATEWAY_RATE_LIMIT_MAX);
  const expMax = Number(env.GATEWAY_RATE_LIMIT_EXPENSIVE_MAX);
  const parsedCors = parseCorsOriginsEnv(env.GATEWAY_CORS_ORIGINS);

  return {
    apiKey: env.GATEWAY_API_KEY ?? '',
    adminSecret: env.GATEWAY_ADMIN_SECRET ?? '',
    appKey: env.GATEWAY_APP_KEY ?? '',
    corsOrigins: parsedCors ?? ['*'],
    enableRateLimit: env.GATEWAY_ENABLE_RATE_LIMIT !== 'false',
    rateLimitWindowMs:
      Number.isFinite(windowMs) && windowMs > 0 ? windowMs : undefined,
    rateLimitMaxRequests:
      Number.isFinite(maxReq) && maxReq > 0 ? maxReq : undefined,
    expensiveRouteMaxRequests:
      Number.isFinite(expMax) && expMax > 0 ? expMax : undefined,
    trustProxy: env.GATEWAY_TRUST_PROXY === 'true',
  };
}

/**
 * Bộ bảo vệ an ninh Production cho Central API Gateway:
 * - Xác thực API Key / Admin Token (`timingSafeEqual`)
 * - Strict CORS Whitelist + Vary: Origin
 * - Rate Limiting 2 tầng (Standard vs Expensive AI/Audit endpoints)
 * - HTTP Security Headers chuẩn OWASP
 */
export class GatewaySecurityGuard {
  private apiKey: string;
  private adminSecret: string;
  private appKey: string;
  private corsOrigins: string[];
  private enableRateLimit: boolean;
  private rateLimitWindowMs: number;
  private rateLimitMaxRequests: number;
  private expensiveRouteMaxRequests: number;
  private expensivePaths: Set<string>;
  private publicPaths: Set<string>;
  private trustProxy: boolean;
  private nowFn: () => number;
  private rateBuckets = new Map<string, { count: number; resetAt: number }>();

  constructor(options?: GatewaySecurityOptions) {
    this.apiKey = options?.apiKey ?? '';
    this.adminSecret = options?.adminSecret ?? '';
    this.appKey = options?.appKey ?? '';
    // Khoá app nằm trong APK; trùng khoá quản trị là lộ toàn quyền
    if (this.appKey && (this.appKey === this.apiKey || this.appKey === this.adminSecret)) {
      throw new Error('GATEWAY_APP_KEY phải khác GATEWAY_API_KEY và GATEWAY_ADMIN_SECRET.');
    }
    this.corsOrigins =
      options?.corsOrigins && options.corsOrigins.length > 0 ? options.corsOrigins : ['*'];
    this.enableRateLimit = options?.enableRateLimit ?? false;
    this.rateLimitWindowMs = Math.max(
      1000,
      options?.rateLimitWindowMs ?? DEFAULT_GATEWAY_SECURITY_OPTIONS.rateLimitWindowMs
    );
    this.rateLimitMaxRequests = Math.max(
      1,
      options?.rateLimitMaxRequests ?? DEFAULT_GATEWAY_SECURITY_OPTIONS.rateLimitMaxRequests
    );
    this.expensiveRouteMaxRequests = Math.max(
      1,
      options?.expensiveRouteMaxRequests ??
        DEFAULT_GATEWAY_SECURITY_OPTIONS.expensiveRouteMaxRequests
    );
    this.expensivePaths = new Set(
      options?.expensivePaths ?? DEFAULT_GATEWAY_SECURITY_OPTIONS.expensivePaths
    );
    this.publicPaths = new Set(
      options?.publicPaths ?? DEFAULT_GATEWAY_SECURITY_OPTIONS.publicPaths
    );
    this.trustProxy = options?.trustProxy ?? false;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  /**
   * Xây dựng GatewaySecurityGuard từ biến môi trường Production/Staging
   */
  static fromEnv(
    env: Record<string, string | undefined> = process.env,
    overrides?: GatewaySecurityOptions
  ): GatewaySecurityGuard {
    const base = buildGatewaySecurityOptionsFromEnv(env);
    return new GatewaySecurityGuard({
      ...base,
      ...(overrides || {}),
    });
  }

  getSecurityConfigSummary(): {
    authEnabled: boolean;
    rateLimitEnabled: boolean;
    corsOrigins: string[];
    rateLimitMaxRequests: number;
    expensiveRouteMaxRequests: number;
  } {
    return {
      authEnabled: Boolean(this.apiKey || this.adminSecret || this.appKey),
      rateLimitEnabled: this.enableRateLimit,
      corsOrigins: [...this.corsOrigins],
      rateLimitMaxRequests: this.rateLimitMaxRequests,
      expensiveRouteMaxRequests: this.expensiveRouteMaxRequests,
    };
  }

  /**
   * Trả về giá trị Access-Control-Allow-Origin hợp lệ, hoặc null nếu origin không nằm trong whitelist
   */
  resolveCorsOrigin(requestOrigin?: string): string | null {
    if (this.corsOrigins.includes('*')) {
      return '*';
    }
    if (requestOrigin && this.corsOrigins.includes(requestOrigin)) {
      return requestOrigin;
    }
    return null;
  }

  extractClientIp(req: IncomingMessage): string {
    if (this.trustProxy) {
      const forwarded = req.headers['x-forwarded-for'];
      if (typeof forwarded === 'string' && forwarded.trim()) {
        return forwarded.split(',')[0].trim();
      }
    }
    return req.socket?.remoteAddress || 'unknown';
  }

  checkAuth(req: IncomingMessage, cleanPath: string): AuthCheckResult {
    if (req.method === 'OPTIONS') {
      return { allowed: true };
    }

    const headerApiKey = req.headers['x-api-key'];
    const headerAdminToken = req.headers['x-admin-token'];
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : undefined;

    const candidates = [headerApiKey, headerAdminToken, bearerToken];
    const matches = (secret: string) =>
      Boolean(secret) && candidates.some((candidate) => timingSafeTokenEqual(candidate, secret));

    if (matches(this.apiKey) || matches(this.adminSecret)) {
      return { allowed: true };
    }

    if (matches(this.appKey)) {
      appClientRequests.add(req);
      const route = `${req.method} ${cleanPath}`;
      return (DEFAULT_GATEWAY_SECURITY_OPTIONS.appRoutes as readonly string[]).includes(route)
        ? { allowed: true }
        : { allowed: false, status: 403, reason: 'Khoá ứng dụng không được phép gọi endpoint này.' };
    }

    if (this.publicPaths.has(cleanPath) || (!this.apiKey && !this.adminSecret && !this.appKey)) {
      return { allowed: true };
    }

    return {
      allowed: false,
      status: 401,
      reason: 'Thiếu hoặc sai API Key / Admin Token truy cập API Gateway.',
    };
  }

  checkRateLimit(req: IncomingMessage, cleanPath: string): RateLimitCheckResult | null {
    if (!this.enableRateLimit || req.method === 'OPTIONS') {
      return null;
    }

    const now = this.nowFn();
    const isExpensive = this.expensivePaths.has(cleanPath);
    const limit = isExpensive ? this.expensiveRouteMaxRequests : this.rateLimitMaxRequests;
    const ip = this.extractClientIp(req);
    const key = `${ip}:${isExpensive ? 'exp' : 'std'}`;

    if (this.rateBuckets.size >= DEFAULT_GATEWAY_SECURITY_OPTIONS.maxTrackedBuckets) {
      for (const [bucketKey, bucket] of this.rateBuckets.entries()) {
        if (bucket.resetAt <= now) {
          this.rateBuckets.delete(bucketKey);
        }
      }
      if (this.rateBuckets.size >= DEFAULT_GATEWAY_SECURITY_OPTIONS.maxTrackedBuckets) {
        const oldest = this.rateBuckets.keys().next().value;
        if (oldest !== undefined) this.rateBuckets.delete(oldest);
      }
    }

    let entry = this.rateBuckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.rateLimitWindowMs };
      this.rateBuckets.set(key, entry);
    }

    entry.count++;
    const remaining = Math.max(0, limit - entry.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    return {
      allowed: entry.count <= limit,
      limit,
      remaining,
      retryAfterSeconds,
    };
  }
}
