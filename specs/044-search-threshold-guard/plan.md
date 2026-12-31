# Plan 044

| File | Việc |
|---|---|
| `src/api/controllers/search-controller.ts` | Sau khi xác định `mode`: nếu `admin`, có `adminSecret` và `x-admin-token` sai thì 403 (cùng điều kiện với `reload-config`). Khách app đã bị ép `citizen` trước đó |
| `src/mcp/civiclaw-mcp-handler.ts` | Đường tra cứu lai của `search_legal_db`: dưới `searchEngine.getConfig().defaultConfidenceThreshold` thì `isFound: false`, `chunks: []`, `message: SEARCH_MESSAGES.NOT_FOUND`. Đường từ khoá đã áp ngưỡng trong engine |

Không có data model, cấu hình hay migration mới.

```mermaid
flowchart LR
  A[mode=admin] --> B{khoá app?}
  B -- có --> C[citizen]
  B -- không --> D{x-admin-token đúng hoặc chưa đặt secret}
  D -- không --> E[403]
  D -- có --> F[admin]
```
