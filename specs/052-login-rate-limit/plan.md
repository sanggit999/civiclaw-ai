# Plan 052

## Hợp đồng

- `admin/lib/login-throttle.ts`:
  - `interface ThrottleOptions { maxAttempts: number; lockMs: number; maxTracked: number }`, `DEFAULT_THROTTLE_OPTIONS = { 5, 15 phút, 10000 }`.
  - `createLoginThrottle(options?)` → `{ attempt(key): { allowed: boolean; retryAfterSeconds: number }, reset(key) }`.
  - `attempt` tính lượt ngay, đồng bộ, trước khi kiểm mật khẩu. Đang khoá thì không gia hạn khoá.
  - Đầy `maxTracked`: chỉ bỏ mục hết hạn; còn đầy thì từ chối khoá mới, `retryAfterSeconds` tới lúc mục sớm nhất hết hạn.
- Route login: kiểu sai, email dài quá 254 hoặc ngoài ASCII → 400; khoá → 429 + `Retry-After`; đúng → `reset`.
- `auth-service`: một câu lỗi duy nhất cho sai email và sai mật khẩu.
- `loginAdmin`: lỗi HTTP có `data.error` thì trả `{ success: false, error }`.

## Luồng

```mermaid
flowchart LR
  P[POST login] --> V{hợp lệ?} -- không --> E400
  V -- có --> T{attempt} -- khoá --> E429
  T -- được --> C[verifyAdminCredentials] -- sai --> E401
  C -- đúng --> R[reset + cookie]
```
