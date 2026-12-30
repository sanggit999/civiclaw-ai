# Plan 040

## Hợp đồng

- `auth-types.ts`: `secretKey` mặc định `''`; `defaultEmail`, `defaultPassword` mặc định `undefined`. Chỉ đọc từ env.
- `auth-edge.ts`: `verifyTokenSignature(token: string, secret: string): Promise<boolean>` dùng Web Crypto (chạy được ở Edge). `resolveRouteAccess` giữ nguyên.
- `middleware.ts`: cookie sai chữ ký coi như không có; route `/api/*` bị từ chối trả 401 JSON thay vì redirect.
- `auth-service.ts`: thiếu khoá thì không ký, không xác minh, đăng nhập báo chưa cấu hình; tài khoản Supabase cần `app_metadata.role === 'superadmin'`.
- `auth-edge.ts`: `safeRedirectPath(raw: string | null): string`, dùng ở trang đăng nhập.
- `supabase-server.ts`: `createSupabaseServerClient(): SupabaseClient | null` tạo client mới cho đăng nhập.
- `lib/api-error.ts` (mới): `internalError(context: string, error: unknown)` ghi log, trả 500 chung.

Next 15.5 không còn lỗi vượt middleware (đã vá từ 15.2.3), nên chốt chặn đặt ở middleware.

## Luồng

```mermaid
flowchart TD
  R[Request] --> S[verifyTokenSignature] --> A[resolveRouteAccess]
  A -->|allow| H[Route]
  A -->|redirect, /api/*| U[401]
  A -->|redirect, trang| L[/login/]
```
