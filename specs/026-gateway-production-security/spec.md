# Spec 026: Production Security — Gateway Auth, Rate Limiting, CORS Whitelist & Admin Proxy

## 1. Vấn đề (Problem Statement)
Hiện tại Central API Gateway (`:3001`) đang mở CORS wildcard (`*`), chưa có giới hạn tần suất (Rate Limiting) chống spam/lạm dụng quota Gemini ở các endpoint tốn tài nguyên (`/api/v1/chat`, `/api/v1/chat/stream`, `/api/v1/contracts/audit`), chưa có cơ chế xác thực API Key / Admin Token tập trung ngoài `/search/reload-config`, và Web Admin (`admin/next.config.mjs`) đang dùng static `rewrites()` nên không thể gắn secret header ở phía server mà không lộ xuống trình duyệt.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **Given** Gateway cấu hình `GATEWAY_API_KEY` (hoặc `GATEWAY_ADMIN_SECRET`),
  **When** client gọi các endpoint nghiệp vụ (`/api/v1/chat`, `/api/v1/contracts/audit`, `/api/v1/search`...) mà thiếu hoặc sai `x-api-key` / `Authorization: Bearer ...` / `x-admin-token`,
  **Then** Gateway từ chối ngay với HTTP `401 UNAUTHORIZED` (so khớp bằng `timingSafeEqual`). Riêng `GET /api/v1/health`, `GET /api/v1/domains` và `OPTIONS` vẫn công khai cho health probe.
- **Given** Gateway cấu hình CORS Whitelist (`GATEWAY_CORS_ORIGINS`),
  **When** trình duyệt gửi request từ origin nằm trong danh sách,
  **Then** trả đúng `Access-Control-Allow-Origin: <origin>` kèm `Vary: Origin`. Nếu origin lạ không nằm trong whitelist, KHÔNG phát header cho phép origin đó.
- **Given** cùng một địa chỉ IP gửi vượt ngưỡng request trong cửa sổ thời gian (`RATE_LIMIT_MAX` chuẩn hoặc `RATE_LIMIT_EXPENSIVE_MAX` riêng cho Chat/Contract Audit),
  **When** vượt hạn mức,
  **Then** Gateway trả HTTP `429 RATE_LIMITED` kèm header `Retry-After` và `X-RateLimit-Remaining: 0`, bảo vệ quota LLM & Supabase. Mọi phản hồi đều đính kèm Security Headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Cache-Control: no-store`).
- **Given** Quản trị viên đã đăng nhập trên Web Admin (`http://localhost:3000`),
  **When** trình duyệt gọi `/api/gateway/*` (bao gồm cả SSE `/api/gateway/chat/stream`),
  **Then** Route Handler server-side `admin/app/api/gateway/[...path]/route.ts` xác thực session cookie Admin, tự động gắn `x-api-key`/`x-admin-token` ở phía server và stream phản hồi về trình duyệt mà không lộ secret ra client.

