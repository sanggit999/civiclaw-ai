# Bước 1: Product Review — Bộ nhớ Đệm Redis Đa Tầng cho RAG & MCP (Redis RAG Cache)

## 1. Vấn đề (Problem Statement)
- **Đối tượng gặp vấn đề:** Công dân sử dụng CivicLaw AI (qua Web Playground và Telegram Bot `@CivicLawAIBot`) và Quản trị viên vận hành API Gateway (`:3001`).
- **Nỗi đau thực tế (Pain Point):**
  1. **Cache hiện tại bị mất sau mỗi lần restart:** `GeminiEmbeddingProvider` (`src/rag/gemini-embedding-provider.ts`) hiện chỉ có `queryCache` trên RAM (`Map`, tối đa 256 phần tử). Mỗi lần khởi động lại Gateway (`:3001`), toàn bộ vector embedding phải gọi lại Gemini API.
  2. **Lặp lại truy vấn giống nhau gây chậm & tốn quota:** Các câu hỏi phổ biến (như *"vượt đèn đỏ xe máy phạt bao nhiêu"*, *"uống rượu lái xe ô tô phạt bao nhiêu"*, *"nguyên tắc bồi thường đất đai"*) được nhiều người hỏi lặp lại liên tục, nhưng `GroundedRagPipeline` (`src/rag/pipeline.ts`) và MCP `search_legal_db` (`src/mcp/civiclaw-mcp-handler.ts`) vẫn phải chạy lại toàn bộ truy xuất Hybrid và gọi lại Gemini LLM từ đầu.
  3. **Chưa có hạ tầng Redis chia sẻ & 0-dependency:** Cần tích hợp **Upstash Redis REST** (miễn phí Free Tier, dùng `fetch` có sẵn của Node.js, không cài thêm package) kèm fallback tự động về `InMemoryCacheStore` khi chạy offline hoặc chưa cấu hình Redis.
- **Hậu quả nếu không làm:**
  - Tốc độ phản hồi cho các câu hỏi lặp lại bị chậm (1–4 giây thay vì < 50ms).
  - Tiêu tốn quota Gemini Embedding & Gemini LLM Free Tier nhanh chóng khi lượng người dùng Telegram tăng lên.

---

## 2. Hành vi mong muốn (Desired Behavior)
1. **Interface `ICacheStore` dùng chung với 2 Backend:**
   - `UpstashRedisCacheStore`: Kết nối Upstash Redis qua HTTP REST (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`) bằng `fetch` chuẩn của Node.js (`0` dependency mới).
   - `InMemoryCacheStore`: Bộ nhớ đệm LRU nhẹ trên RAM dùng làm fallback tự động khi không có cấu hình Redis hoặc khi kiểm thử offline.
2. **Cache 3 tầng an toàn (Multi-Layer RAG Cache):**
   - **Tầng 1 — Query Embedding (768d):** Cache vector embedding chuẩn hóa theo `normalizedQuery` để tránh gọi lại `gemini-embedding-001`.
   - **Tầng 2 — Search Chunks (`search_legal_db` / `ILegalRetriever`):** Cache danh sách `chunks` + `topScore` theo `(normalizedQuery, domain, limit, corpusVersion)`.
   - **Tầng 3 — Grounded RAG Answer (`GroundedRagPipeline`):** Chỉ cache câu trả lời **stateless** (không có `history`, không có `persona`, không có `telegramId`) **SAU KHI đã vượt qua Lớp 3 `CitationVerifier` (`isGrounded === true` và `!degradedMode`)**.
3. **Fail-Open & Không rò rỉ PII (Invariants):**
   - Nếu Redis timeout, lỗi mạng, hoặc trả HTTP 5xx, hệ thống **tuyệt đối không làm lỗi request người dùng** — tự bỏ qua cache (Fail-Open) và ghi log cảnh báo nhẹ.
   - Không bao giờ cache câu trả lời mang ngữ cảnh riêng của người dùng (`history`, `persona`, `telegramId`).
   - Hỗ trợ `corpusVersion` (và TTL riêng từng tầng qua cấu hình) để tự vô hiệu cache cũ khi cập nhật bộ luật mới.

---

## 3. Bản dựng Luồng Xử Lý (Mock-up)

```text
+-----------------------------------------------------------------------------+
| CIVICLAW 3-LAYER RAG CACHE FLOW (UPSTASH REDIS REST + IN-MEMORY FALLBACK)   |
+-----------------------------------------------------------------------------+
| [User Query: "vượt đèn đỏ xe máy phạt bao nhiêu" | stateless]               |
|   │                                                                         |
|   ▼                                                                         |
| [1. Check Redis Answer Cache: rag:ans:<corpusVer>:<sha256>]                 |
|   ├── HIT  ──> Trả ngay GroundedRagResponse (< 30ms, 0 LLM, 0 Embedding)    |
|   └── MISS ──> [2. Check Embedding & Search Cache]                          |
|                  ├── HIT  (embed/chunks) ──> Bỏ qua Embedding/Supabase      |
|                  └── MISS ──> Hybrid Retriever (Vector + BM25, 8,666 chunks)|
|                                 │                                           |
|                                 ▼                                           |
|                        [Lớp 1: Confidence Gate]                             |
|                          ├── < threshold -> Gap Queue (KHÔNG cache answer)  |
|                          └── >= threshold -> [Lớp 2: LLM] -> [Lớp 3: Verify]|
|                                                │                            |
|                                                ▼ (isGrounded === true)      |
|                                       [Write-back Redis (TTL)]              |
+-----------------------------------------------------------------------------+
```

---

## 4. Làm rõ Yêu cầu (Clarify)
- [x] **Q1 (Kết nối Redis):** Dùng **Upstash Redis REST** (`0` dependency mới qua `fetch` native của Node.js) + `InMemoryCacheStore` fallback.
- [x] **Q2 (Phạm vi Cache):** Cache cả 3 tầng an toàn: **Query Embedding (768d)** + **Search Chunks** + **Grounded Answer (stateless, đã verify)**.
- [x] **Q3 (Xử lý sự cố Redis):** Áp dụng cơ chế **Fail-Open** — nếu Redis lỗi/timeout, coi như Cache Miss và tiếp tục chạy pipeline bình thường.

---

## 5. Tiêu chí Nghiệm thu BDD (Given-When-Then)

### Kịch bản 1: Cache Hit cho Grounded Answer (Stateless)
- **Given** `GroundedRagPipeline` nhận câu hỏi stateless `"vượt đèn đỏ xe máy phạt bao nhiêu"` lần 1, truy xuất và kiểm chứng thành công (`isGrounded: true`, `degradedMode: false`).
- **When** nhận lại cùng câu hỏi (hoặc khác hoa/thường, khoảng trắng thừa) ở lần 2 với cùng `domain` và `corpusVersion`.
- **Then** trả về kết quả từ `ICacheStore` với `fromCache: true`, **không gọi lại `ILegalRetriever` và `ILlmProvider`**.

### Kịch bản 2: Không cache câu trả lời chưa kiểm chứng, lỗi fallback, hoặc có PII/Context riêng
- **Given** một truy vấn có `history` / `persona` (hội thoại cá nhân), hoặc câu trả lời không đạt `isGrounded: true` (`unverifiedCitations` > 0 hoặc `fallbackTriggered: true` hoặc `degradedMode: true`).
- **When** `GroundedRagPipeline.query()` hoàn tất.
- **Then** **tuyệt đối không ghi** câu trả lời đó vào `ICacheStore` để tránh rò rỉ ngữ cảnh riêng hoặc cache câu trả lời ảo giác.

### Kịch bản 3: Cache Embedding (768d) & Search Chunks (`search_legal_db`)
- **Given** `GeminiEmbeddingProvider` và `CivicLawMcpHandler` (`search_legal_db`) được gắn `ICacheStore`.
- **When** gọi embed cùng một câu hỏi 2 lần hoặc gọi `search_legal_db` lặp lại với cùng `(query, domain, limit)`.
- **Then** lần 2 đọc từ `ICacheStore` và **không gọi lại** Gemini Embedding API hay tìm kiếm lại trên engine.

### Kịch bản 4: Fail-Open khi Upstash Redis lỗi hoặc Timeout
- **Given** `UpstashRedisCacheStore` gặp lỗi mạng, HTTP 500, hoặc vượt quá `timeoutMs` cấu hình.
- **When** `GroundedRagPipeline` hoặc `GeminiEmbeddingProvider` đọc/ghi cache.
- **Then** hệ thống bắt lỗi an toàn, coi như Cache Miss, không văng exception ra ngoài, và vẫn trả về câu trả lời pháp lý bình thường.

### Kịch bản 5: Anti-Hardcode & Cache Invalidation theo `corpusVersion`
- **Given** cấu hình `RagCacheConfig` với `corpusVersion` thay đổi từ `"v1"` sang `"v2"` (hoặc TTL tùy biến).
- **When** truy vấn lại cùng câu hỏi cũ sau khi đổi `corpusVersion`.
- **Then** tạo ra cache key mới (Cache Miss), không dùng nhầm kết quả của bộ luật cũ `"v1"`.
