# Plan 051

## Hợp đồng

- `HealthControllerOptions.dbTimeoutMs?: number`, mặc định `DEFAULT_DB_TIMEOUT_MS = 3000`.
- `type DatabaseStatus = 'healthy' | 'degraded' | 'unreachable' | 'not_configured'`.
- `private checkDatabase(): Promise<DatabaseStatus>`: truy vấn `legal_domains` kèm `AbortSignal.timeout`.
  supabase-js không ném khi mất mạng hay bị huỷ mà trả `error` với `status: 0`, nên `status === 0` là `unreachable`.
- `status = database === 'healthy' ? 'ok' : 'degraded'`. HTTP luôn 200.

- `admin/lib/api-client.ts` `fetchGatewayHealth`: thêm `cache: 'no-store'` (đo được 6,06s so với 3,05s cho lệnh thứ hai).

## Luồng

```mermaid
flowchart LR
  H[GET /health] --> C{có client?}
  C -- không --> N[not_configured]
  C -- có --> Q[ping tối đa 3s] --> R[healthy / degraded / unreachable]
  N --> S[status]
  R --> S
```

## Kiểm thử

Dùng client supabase-js thật, trỏ vào HTTP server giả ở biên ngoài (trả 200, trả 400, treo).
