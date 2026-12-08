# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Redis RAG Cache (Spec 030)

> **Nguyên tắc phân rã công việc:**
> - Chia theo **Lát cắt dọc (Vertical Slices)**: mỗi lát cắt hoàn thiện trọn vẹn từ Input -> Logic -> Output và có lệnh kiểm tra độc lập.
> - **Chỉ đánh dấu `[x]` sau khi lệnh kiểm tra của lát cắt đó chạy XANH (Test Passed).**

---

### Lát cắt 1: Luồng cốt lõi tối thiểu (Core Happy Path Slice — `ICacheStore` & Grounded RAG Cache)
*Mục tiêu: Xây dựng `ICacheStore`, `InMemoryCacheStore`, helper tạo cache key chuẩn hóa theo `RagCacheConfig`, và tích hợp tầng Answer Cache vào `GroundedRagPipeline` để chạy E2E offline.*
- [x] `t1.1: Tạo src/cache/types.ts (ICacheStore, RagCacheConfig, DEFAULT_RAG_CACHE_CONFIG, UpstashRedisConfig) và src/cache/cache-key.ts`
- [x] `t1.2: Tạo src/cache/in-memory-cache-store.ts (TTL + LRU cap theo config)`
- [x] `t1.3: Viết Unit Test Happy Path trong specs/030-redis-rag-cache/tests/redis-rag-cache.test.ts (Test ĐỎ: GroundedRagPipeline lần 1 gọi retriever/LLM, lần 2 trả từ cache với fromCache: true và 0 lần gọi lại retriever/LLM; không cache khi có history hoặc isGrounded: false)`
- [x] `t1.4: Tích hợp cacheStore vào GroundedRagPipeline (src/rag/pipeline.ts) và RagQueryResponse (src/rag/types.ts) để test XANH`
*👉 Lệnh kiểm tra Lát 1:* `npm test -- specs/030-redis-rag-cache/tests/redis-rag-cache.test.ts -t "Happy Path|Isolation"`

---

### Lát cắt 2: Upstash Redis REST, Fail-Open Resilience & Anti-Hardcode
*Mục tiêu: Cài đặt `UpstashRedisCacheStore` (thuần `fetch` Node 22, 0 dependency mới), chứng minh cơ chế Fail-Open khi Redis lỗi/timeout, và kiểm chứng `corpusVersion` / `RagCacheConfig`.*
- [x] `t2.1: Viết Unit Test cho UpstashRedisCacheStore (mock fetch trong tests/: kiểm tra GET/SETEX, header Authorization, Fail-Open khi HTTP 500 hoặc timeout, và đổi corpusVersion làm miss cache cũ) (Test ĐỎ)`
- [x] `t2.2: Cài đặt src/cache/upstash-redis-cache-store.ts (UpstashRedisCacheStore + createCacheStoreFromEnv) để test XANH`
*👉 Lệnh kiểm tra Lát 2:* `npm test -- specs/030-redis-rag-cache/tests/redis-rag-cache.test.ts -t "Upstash|Resilience|Config"`

---

### Lát cắt 3: Embedding Cache, MCP `search_legal_db` Cache & Gateway Wiring
*Mục tiêu: Nối `ICacheStore` vào `GeminiEmbeddingProvider` (768d) và `CivicLawMcpHandler` (`search_legal_db`), đồng thời nối `createCacheStoreFromEnv()` vào `gateway-factory.ts` & `start-gateway.mjs`.*
- [x] `t3.1: Viết Integration Test kiểm chứng Embedding Cache (không gọi lại Gemini API lần 2) và MCP search_legal_db Cache (không gọi lại searchEngine lần 2) (Test ĐỎ)`
- [x] `t3.2: Tích hợp cacheStore vào GeminiEmbeddingProvider (src/rag/gemini-embedding-provider.ts), CivicLawMcpHandler (src/mcp/civiclaw-mcp-handler.ts, src/mcp/types.ts), và wiring trong src/api/gateway-factory.ts + scripts/start-gateway.mjs để test XANH`
- [x] `t3.3: Cập nhật .env.example (thêm UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, RAG_CACHE_CORPUS_VERSION) và chạy toàn bộ test suite (npm run build && npm test)`
- [x] `t3.4: Kích hoạt Code Review độc lập (/code-review)`
*👉 Lệnh kiểm tra Lát 3:* `npm run build && npm test`

---

## 📋 Checklist Nghiệm thu Chống Hardcode (Bắt buộc thỏa mãn trước khi Done)
- [x] **Bí mật & Credentials:** Không hardcode `UPSTASH_REDIS_REST_URL` hoặc `UPSTASH_REDIS_REST_TOKEN` trong `src/` (đọc từ `process.env` hoặc `UpstashRedisConfig`).
- [x] **Số ma thuật (Magic Numbers):** Toàn bộ TTL, `timeoutMs`, `keyPrefix`, `corpusVersion`, `maxInMemoryEntries` nằm trong `DEFAULT_RAG_CACHE_CONFIG`.
- [x] **Dependencies:** Không cài thêm package ngoài vào `package.json` (dùng `fetch` và `node:crypto` chuẩn của Node.js).
- [x] **Mock Isolation:** Mọi mock `fetch` hoặc dữ liệu test chỉ nằm trong `tests/`.

---

## 🛡️ Chốt chặn Thẩm định & Bảo mật (Code Review Gate)
- [x] Kích hoạt Code Review độc lập (`/code-review`).
- [x] Không còn phát hiện mức **Critical** hoặc **Important** (đặc biệt kiểm tra Fail-Open và không cache dữ liệu có PII/`history`).
- [x] Reviewer xác nhận kết luận: **PASS (Ready to merge)**.
