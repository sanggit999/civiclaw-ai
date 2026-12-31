# Plan 042

## Thay đổi

| File | Việc |
|---|---|
| `src/api/controllers/search-controller.ts` | Tạo bộ ghi bằng `createGatewayGapRecorder(client, queue)` có sẵn; ghi ở một chỗ chung cho cả đường tra cứu lai và đường từ khoá |
| `src/session/pipeline.ts` | Export `isPastedContract(text)` (gộp `isContractClauseAuditRequest` và `hasPastedClause`), chat và search dùng chung |

`src/search/engine.ts` chỉ thêm thông điệp `SEARCH_MESSAGES.NOT_FOUND` (không nhắc hàng đợi), logic không đổi: bộ thẩm định hợp đồng cũng gọi nó, nên không đưa việc ghi DB xuống engine. Controller truyền `skipGapLogging: true` và tự ghi.

## Hợp đồng

```ts
export function isPastedContract(text: string): boolean;

// SearchController (private)
recordGap(query: string, body: SearchRequestBody): Promise<boolean>; // true khi đã lưu
```

Bảng và hàm lấy từ `specs/003-supabase-storage/schema.sql`: `record_unresolved_query(p_query_text, p_domain_guess)` → `unresolved_queries`. Không có migration.

Không có cấu hình mới. Không có Supabase thì ghi RAM như trước.

```mermaid
flowchart LR
  A[POST /api/v1/search] --> B{citizen, không thấy, đủ dài}
  B -- không --> R[trả kết quả]
  B -- có --> C{docNumber hoặc dán hợp đồng}
  C -- có --> R
  C -- không --> D[gapRecorder.recordQuery] --> E[(unresolved_queries)]
  D -- lỗi --> F[log cảnh báo, loggedToKnowledgeGap=false] --> R
```
