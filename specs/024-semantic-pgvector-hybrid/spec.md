# Spec 024: Nâng Cấp Tầng 3 Chuyên Sâu — Semantic `pgvector` & Hybrid RRF Retrieval

## 1. Vấn đề (Problem Statement)
Mặc dù bảng `public.legal_chunks` trên Supabase đã dựng sẵn cột `embedding VECTOR(768)` và chỉ mục HNSW (`idx_legal_chunks_embedding`), hiện thực tế trong DB **0 / 6.568 chunks** có vector (`withEmbedding = 0`), và luồng truy xuất ở Gateway (`createRetrieverFromSearchEngine`) vẫn chạy thuần từ khóa in-memory (Auto-IDF + Bigram).
Hệ quả:
1. Các câu hỏi diễn đạt tự nhiên dùng từ đồng nghĩa, không trùng mặt chữ với điều luật (ví dụ: *"bị sếp cho nghỉ ngang không báo trước"*, *"cầm cố nhà để vay tiền bị xiết nợ"*) khó đạt ngưỡng tin cậy ở vòng 1, phải phụ thuộc LLM Query Rewrite.
2. Năng lực `pgvector` HNSW đã thiết kế ở Spec 003 chưa được khai thác thực sự.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **Given** hệ thống cấu hình `GEMINI_API_KEY` và `GeminiEmbeddingProvider` (`gemini-embedding-001`, `outputDimensionality: 768`),
  **When** gọi `embedQuery(text)` hoặc `embedDocuments(items)`,
  **Then** trả về vector chuẩn hóa 768 chiều; các truy vấn lặp lại đọc từ cache nội bộ không gọi lại API, và lỗi mạng/quota không làm sập Gateway.
- **Given** kho `legal_chunks` trên Supabase đã được backfill vector 768 chiều qua script có cơ chế resume + backoff (`scripts/backfill-embeddings.mjs`),
  **When** `HybridLegalRetriever.search(query)` chạy trong luồng Chat RAG & Search,
  **Then** thực thi song song 2 nhánh **Lexical (`LegalSearchEngine`)** + **Semantic (`pgvector` RPC)** và hợp nhất bằng **Reciprocal Rank Fusion (RRF)** kèm hiệu chuẩn điểm `score`:
  - Truy vấn từ khóa/số hiệu điều luật giữ nguyên độ chính xác của nhánh Lexical.
  - Truy vấn đồng nghĩa ngữ nghĩa (Lexical thấp) vẫn được nhánh Semantic tìm trúng điều luật liên quan và vượt ngưỡng tin cậy `0.65`.
  - Truy vấn ngoài phạm vi (Out-of-Scope) không bị vector nâng điểm giả; vẫn bị chặn bởi Confidence Gate và ghi nhận Knowledge Gap.
- **Given** Supabase hoặc Gemini Embedding tạm gián đoạn / offline,
  **When** gọi `HybridLegalRetriever.search()`,
  **Then** hệ thống tự động hạ cấp mượt mà (Graceful Fallback) về nhánh Lexical in-memory mà không trả lỗi 500.

## 3. Ranh giới An toàn (Invariants)
- Không làm giảm tỷ lệ `Recall@K` hoặc `OOS` của bộ Golden Eval hiện hữu.
- Script backfill bắt buộc hỗ trợ `--dry-run`, batch size cấu hình được, retry backoff khi gặp `429/503`, và bỏ qua chunk đã có vector trên Supabase (resumable).
- Tài liệu hóa SQL nâng cấp RRF (`specs/024-semantic-pgvector-hybrid/migration.sql`) theo chuẩn `supabase-postgres-best-practices` mà vẫn tương thích ngược với RPC `match_legal_chunks` hiện hành trên Supabase.
