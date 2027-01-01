# Plan 049

Spec: [spec.md](spec.md).

## Hợp đồng

| Thành phần | Thay đổi |
|---|---|
| `admin/lib/format-uptime.ts` (mới) | `formatUptime(seconds: number): string` → "N giây", "N phút", "N giờ M phút" |
| `fetchGatewayHealth` | thêm `unreachable?: boolean`, `true` khi không gọi được gateway |
| `GET /api/stats` | `groundedRatioPercent` chỉ tính `role = 'assistant'`; `chatMessagesCount` vẫn là tổng |
| `app/page.tsx` | bỏ thẻ nhật ký, thẻ trích dẫn, cột trạng thái; số văn bản lấy từ `fetchLegalDomains` |
| `components/AdminShell.tsx` | trạng thái theo health, gọi lại mỗi `HEALTH_POLL_MS` (30 giây); người dùng chỉ hiện khi lấy được |

```mermaid
graph LR
  AdminShell --> H[fetchGatewayHealth] --> G[gateway /health]
  Dashboard --> H
  Dashboard --> S[/api/stats/]
  Dashboard --> D[fetchLegalDomains]
```
