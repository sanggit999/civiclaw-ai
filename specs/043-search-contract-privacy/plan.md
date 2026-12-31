# Plan 043

| File | Việc |
|---|---|
| `src/session/pipeline.ts` | Export `hasPastedClause` (luật có sẵn của spec 041) |
| `src/api/controllers/search-controller.ts` | `shouldUseHybrid` thêm điều kiện `!hasPastedClause(queryText)`; câu đó đi đường từ khoá có sẵn |
| `src/mcp/civiclaw-mcp-handler.ts` | Đường từ khoá đổi `NOT_FOUND_FALLBACK` thành `SEARCH_MESSAGES.NOT_FOUND` |

```ts
export function hasPastedClause(text: string): boolean;
```

Không có data model, cấu hình hay migration mới. Ghi hàng đợi vẫn theo `isPastedContract` (spec 042).

```mermaid
flowchart LR
  A[POST /api/v1/search] --> B{hasPastedClause}
  B -- có --> L[tra từ khoá trong gateway]
  B -- không --> H[tra lai: có thể gọi embedding]
```
