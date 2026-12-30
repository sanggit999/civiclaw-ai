# Plan 037

## Thiết kế (`src/api/types.ts`, dùng chung)

- `INTERNAL_ERROR_MESSAGE`: thông báo chung cho mọi lỗi 500.
- `sendInternalError(res: ServerResponse, code: string, error: unknown): void`: lấy `requestId` từ header `X-Request-Id` router đã đặt (không có thì sinh mới), ghi log lỗi gốc, gửi 500 với `details.requestId`.
- `InvalidJsonError`: `parseJsonBody` ném khi JSON sai; router đổi thành 400 `BAD_REQUEST`.

Không cần `ConfigOptions`: không có giá trị cấu hình mới.

## Luồng

```mermaid
flowchart TD
  H[Controller ném hoặc bắt lỗi] -->|InvalidJsonError| B[400 BAD_REQUEST]
  H -->|lỗi nghiệp vụ đã phân loại| K[4xx giữ thông báo]
  H -->|lỗi khác| S[sendInternalError] --> L[log + requestId]
  S --> C[500 thông báo chung]
```

`health` giữ 200, `database` chỉ còn `degraded` hoặc `unreachable`; chi tiết ghi log.
