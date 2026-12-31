# Plan 045

| File | Việc |
|---|---|
| `src/rag/ollama-embedding-provider.ts` (tạo mới) | `IEmbeddingProvider` gọi `POST {OLLAMA_BASE_URL}/api/embed`, kiểm số chiều |
| `src/rag/embedding-setup.ts` (tạo mới) | Đọc env, trả provider, cột, hàm RPC, ngưỡng |
| `src/storage/supabase-legal-repo.ts` | Tên hàm RPC truyền qua constructor, mặc định `match_legal_chunks` |
| `src/storage/embedding-backfill.ts` (tạo mới) | Tạo vector cho các đoạn còn thiếu ở đúng cột; không đụng cột còn lại |
| `scripts/backfill-embeddings.mjs`, `scripts/start-gateway.mjs` | Dùng `embedding-setup` |
| `scripts/eval-embedding.mjs` (tạo mới) | Chạy bộ câu hỏi `eval/questions.json` trên DB thật (tiêu chí 3, 4) |
| `specs/045-local-embedding/migration.sql` | **Tạo mới:** cột `embedding_local VECTOR(1024)`, chỉ mục, hàm `match_legal_chunks_local` |

```ts
export interface EmbeddingSetup {
  provider?: IEmbeddingProvider;      // undefined: chỉ tra từ khoá
  modelName: string;
  dimensions: number;
  column: 'embedding' | 'embedding_local';
  matchRpc: 'match_legal_chunks' | 'match_legal_chunks_local';
  retrieverConfig: HybridRetrieverConfig;
}
export function createEmbeddingSetup(env, createGemini): EmbeddingSetup;
```

Ngưỡng cho `ollama`: `semanticConfidenceFloor = 0.72`. Đo ngày 01/01/2027 trên bộ tra cứu lai: 0,70 để lọt 1/10 câu ngoài phạm vi; 0,72 không lọt câu nào, 7/20 câu trong phạm vi đạt ngưỡng.

Biến mới: `EMBEDDING_PROVIDER`, `OLLAMA_BASE_URL`, `OLLAMA_EMBEDDING_MODEL`.

Ràng buộc: bảng cần giữ vector cũ, nên upsert không được gửi cột `embedding` khi ghi `embedding_local`.

```mermaid
flowchart LR
  Q[câu hỏi] --> S{EMBEDDING_PROVIDER}
  S -- ollama --> O[Ollama local] --> R[match_legal_chunks_local]
  S -- gemini --> G[Gemini] --> M[match_legal_chunks]
  O -- lỗi --> L[tra từ khoá]
```
