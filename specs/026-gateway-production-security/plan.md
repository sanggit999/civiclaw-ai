# Plan 026: Kiến Trúc Bảo Mật Gateway & Admin Server-Side Proxy

## 1. Thành phần Cốt lõi
1. **`src/api/security-middleware.ts` (`GatewaySecurityGuard`):**
   - Tách riêng logic xác thực, CORS whitelist, security headers, và Sliding/Fixed-Window Rate Limiter.
   - Đọc cấu hình từ `GatewaySecurityOptions` hoặc biến môi trường (`GATEWAY_API_KEY`, `GATEWAY_ADMIN_SECRET`, `GATEWAY_CORS_ORIGINS`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`, `RATE_LIMIT_EXPENSIVE_MAX_REQUESTS`).
   - Hỗ trợ `timingSafeTokenEqual(a, b)` tái sử dụng chung (cả `SearchController` cũng có thể dùng).
   - Rate Limiter phân 2 nhóm route:
     - `expensive`: `/api/v1/chat`, `/api/v1/chat/stream`, `/api/v1/contracts/audit` (giới hạn chặt hơn, mặc định `30 req/60s`).
     - `standard`: các route còn lại (mặc định `120 req/60s`).
     - Có cơ chế dọn dẹp entry hết hạn (bounded map size) để không rò rỉ bộ nhớ.
2. **`src/api/router.ts` & `src/api/types.ts` & `src/api/gateway-factory.ts`:**
   - Thêm `security?: GatewaySecurityOptions` vào `GatewayConfig`.
   - `HttpRouter.handle()` áp dụng Security Headers, strict CORS Whitelist, Rate Limit check (`429`) và API Auth check (`401`) trước khi gọi route handler.
   - `scripts/start-gateway.mjs`: Nạp cấu hình bảo mật từ `.env` và kích hoạt Rate Limiting + Security Headers + CORS Whitelist trên Gateway.
3. **Web Admin Proxy (`admin/app/api/gateway/[...path]/route.ts` & `admin/next.config.mjs`):**
   - Xóa static rewrite `/api/gateway/:path*` khỏi `admin/next.config.mjs`.
   - Tạo Route Handler `admin/app/api/gateway/[...path]/route.ts` hỗ trợ `GET`, `POST`, `PUT`, `DELETE`:
     - Kiểm tra session cookie (`verifySessionToken` hoặc `extractSessionPayload`).
     - Proxy tới `${NEXT_PUBLIC_API_GATEWAY_URL || 'http://localhost:3001'}/api/v1/...`, gắn header `x-api-key` / `x-admin-token` từ env server-side.
     - Truyền thẳng stream (`upstreamRes.body`) cho SSE `/chat/stream` để giữ nguyên real-time streaming.

## 2. Ranh giới An toàn (Invariants)
- Khi `GATEWAY_API_KEY` chưa được khai báo (môi trường test/dev tối giản), các bài test cũ Spec 008–025 tiếp tục hoạt động bình thường.
- Không lộ `GATEWAY_API_KEY` hay `GATEWAY_ADMIN_SECRET` sang client bundle (`NEXT_PUBLIC_*`).

