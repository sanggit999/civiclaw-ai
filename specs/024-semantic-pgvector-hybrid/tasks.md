# Tasks 024: Lát Cắt Dọc Semantic pgvector & Hybrid RRF

- [x] **t1 (Lát 1 - Embedding Provider):** Cài đặt `src/rag/gemini-embedding-provider.ts` (768d, L2 normalize, query cache, batch embed, backoff + fail-fast daily quota cooldown) kèm kiểm thử mock HTTP offline.
- [x] **t2 (Lát 2 - Hybrid RRF Retriever):** Cài đặt `src/search/hybrid-retriever.ts` hợp nhất Lexical (`LegalSearchEngine`) + Semantic (`pgvector`), xử lý graceful fallback khi offline/lỗi, chống false positive câu OOS.
- [x] **t3 (Lát 3 - Migration SQL & Backfill Resumable):** Tạo `specs/024-semantic-pgvector-hybrid/migration.sql` (Hybrid RRF + Partial Index) và `scripts/backfill-embeddings.mjs` (`npm run backfill:embeddings`); đã backfill thực tế 955 / 6.568 chunks trong đợt 1 theo giới hạn 1.000 RPD Free Tier (tự động resume các đợt tiếp theo).
- [x] **t4 (Lát 4 - Tích hợp Gateway, Health Coverage, Eval & Code Review Gate):** Nối `HybridLegalRetriever` vào `scripts/start-gateway.mjs`, `SearchController`, `EvalRunner` (`--semantic`), hiển thị `embeddedChunkCount` tại `HealthController` & Admin, chạy full build/test/eval và vượt qua Code Review Gate.
