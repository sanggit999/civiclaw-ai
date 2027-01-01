# Plan 048

Spec: [spec.md](spec.md).

## Hợp đồng

| Thành phần | Thành công | Rỗng | Lỗi |
|---|---|---|---|
| `GET /api/sessions` (danh sách, `?id=`) | 200 + mảng | 200 + `[]` | 503 + `{ error }` chung |
| `GET /api/stats` | 200 + `AdminSystemStats` | số 0 thật | 503 nếu thiếu cấu hình hoặc bất kỳ phép đếm nào lỗi |
| `fetchAdminStats`, `fetchUnresolvedQueries`, `fetchSystemConfigs`, `fetchChatSessions`, `fetchChatSessionMessages` | dữ liệu | `[]` | **ném lỗi**, trang bắt |
| `fetchLegalDomains` | dữ liệu | `domains: []` | `totalChunks: 0, domains: [], errorMessage` |
| `searchLaws`, `auditContractDirect` | như cũ | như cũ | `errorMessage`, không có kết quả hay điểm |
| `fetchGatewayHealth` | `chunkCount` từ gateway | | không có `chunkCount` |
| Agent không có RAG pipeline | | | "chưa đủ căn cứ", `isGrounded: false`, `citations: []` |

## Types

- `GatewayHealthResponse.database.chunkCount?: number` (trước là bắt buộc).
- `LegalDomainsResponse.errorMessage?: string`; bỏ `isOfflineFallback` ở cả hai response.
- Không có option hay config mới.

## Giao diện

Trang bắt lỗi, hiện `Banner` kèm nút "Thử lại", số liệu hiện "—". `/configs` khoá nút Lưu khi chưa đọc được cấu hình, để giá trị mặc định trên form không ghi đè DB.

```mermaid
graph LR
  Page --> Client[api-client] --> Route[route / gateway] --> DB[(Supabase)]
  DB -- lỗi --> Route -- 503 --> Client -- throw / errorMessage --> Page -- Banner + Thử lại --> Admin
```
