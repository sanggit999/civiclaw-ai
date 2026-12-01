# Plan 024: Kiến Trúc `GeminiEmbeddingProvider` & `HybridLegalRetriever`

## 1. Hợp đồng Thành phần
1. **`src/rag/gemini-embedding-provider.ts`:**
   - `IEmbeddingProvider`: `{ embedQuery(text): Promise<number[]>; embedDocuments(items): Promise<number[][]>; getStats(): EmbeddingStats }`
   - `GeminiEmbeddingProvider`: gọi REST `embedContent` / `batchEmbedContents` của `gemini-embedding-001` (`outputDimensionality: 768`), chuẩn hóa L2 vector, tích hợp FIFO/LRU query cache (mặc định 256 mục), timeout `AbortController`, exponential backoff cho batch.
   - Đọc model & dimensions qua cấu hình hoặc `ModelRegistry.getEmbeddingConfig()` (không hardcode).
2. **`src/search/hybrid-retriever.ts`:**
   - `HybridLegalRetriever implements ILegalRetriever`:
     - Nhận `searchEngine: LegalSearchEngine` (nhánh Lexical), `vectorRepo?: IVectorLegalSearcher` (tương thích `SupabaseLegalRepository`), `embeddingProvider?: IEmbeddingProvider`, và `HybridRetrieverConfig` (cấu hình `rrfK`, `lexicalWeight`, `vectorWeight`, `minSemanticSimilarity`, `semanticConfidenceFloor`, `candidateMultiplier`).
     - Thuật toán hợp nhất:
       - Chạy Lexical sync + Semantic async (bắt lỗi an toàn -> fallback `lexical_fallback`).
       - Chỉ giữ ứng viên Semantic có `similarity >= minSemanticSimilarity` để chống false positive cho câu hỏi OOS.
       - Xếp hạng theo **RRF** `lexicalWeight / (rrfK + rankLex) + vectorWeight / (rrfK + rankVec)`.
       - Điểm tin cậy trả ra (`score`) kết hợp điểm Lexical và điểm Semantic đã hiệu chuẩn sao cho cả câu khớp từ khóa lẫn câu đồng nghĩa đều đạt chuẩn ngưỡng `0.65`, còn câu OOS vẫn `< 0.65`.
3. **Backfill & Migration:**
   - `scripts/backfill-embeddings.mjs`: Nạp vector theo batch `50` chunks từ `data/processed/`, truy vấn các ID còn thiếu `embedding IS NULL` trên Supabase để resume, upsert bằng `toSupabaseLegalRow(chunk, embedding)` (đầy đủ NOT NULL fields), throttle + retry backoff.
   - `specs/024-semantic-pgvector-hybrid/migration.sql`: Tối ưu `match_legal_chunks` server-side Hybrid RRF (Vector + FTS `ts_rank`) + partial index theo chuẩn `supabase-postgres-best-practices`.
4. **Gateway & Eval Integration:**
   - `scripts/start-gateway.mjs`: Dùng `HybridLegalRetriever` cho `GroundedRagPipeline` (và `SearchController` ở citizen mode khi bật semantic).
   - `src/api/controllers/health-controller.ts`: Bổ sung `database.embeddedChunkCount` khi có dữ liệu coverage.
   - `src/eval/golden-dataset.ts` / `scripts/run-eval.mjs`: Mở rộng benchmark hỗ trợ kiểm chứng cả nhánh Semantic synonym queries.

## 2. Sơ đồ Luồng (Call Graph)
```mermaid
flowchart LR
  Q[Query Text] --> H[HybridLegalRetriever]
  H --> L[Branch A: LegalSearchEngine Lexical + Auto-IDF]
  H --> E[GeminiEmbeddingProvider 768d + Cache]
  E -->|OK| V[Branch B: Supabase match_legal_chunks HNSW]
  E -->|Timeout/Error| F[Graceful Lexical Fallback]
  L --> RRF[RRF Rank Fusion + Calibrated Confidence]
  V --> RRF
  F --> RRF
```
