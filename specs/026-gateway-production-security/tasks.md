# Tasks 026: Lát Cắt Dọc Bảo Mật Production Gateway

- [x] **t1 (Lát 1 - Gateway Security Guard):** Cài đặt `src/api/security-middleware.ts` với `timingSafeTokenEqual`, CORS whitelist, Security Headers, API Auth và Per-IP Rate Limiter 2 tầng (`standard` / `expensive`).
- [x] **t2 (Lát 2 - Tích hợp HttpRouter & Gateway Bootstrap):** Nối `GatewaySecurityGuard` vào `src/api/router.ts`, `src/api/types.ts`, `scripts/start-gateway.mjs`, và `.env.example`.
- [x] **t3 (Lát 3 - Admin Server-Side Proxy):** Tạo `admin/app/api/gateway/[...path]/route.ts` hỗ trợ SSE streaming + auth cookie + inject secret header ở server; gỡ static rewrite khỏi `admin/next.config.mjs`.
- [x] **t4 (Lát 4 - Tests & Code Review Gate):** Viết `specs/026-gateway-production-security/tests/security-gateway.test.ts`, chạy build/tsc/admin build/test/eval và vượt qua Code Review Gate.

