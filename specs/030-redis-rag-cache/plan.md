# Bước 2 & Bước 3: Kiến trúc & Program Design — Redis RAG Cache (Spec 030)

## 1. Hợp đồng giữa các Thành phần (Component Contracts)

```text
[Gateway / MCP / RAG]
   │
   ├──> GeminiEmbeddingProvider ──> ICacheStore (key: embed:<ver>:<sha256>)
   │
   ├──> CivicLawMcpHandler (search_legal_db) ──> ICacheStore (key: search:<ver>:<domain>:<limit>:<sha256>)
   │
   └──> GroundedRagPipeline ──> ICacheStore (key: rag:<ver>:<domain>:<sha256>)
                                    │
                                    ├── UpstashRedisCacheStore (fetch REST -> Upstash)
                                    └── InMemoryCacheStore (LRU Map fallback)
```

- **Tái sử dụng (Ponytail 7-Rung):**
  - Tái sử dụng `node:crypto` (`createHash('sha256')`) và `fetch` native của Node.js 22 — **0 dependency mới** trong `package.json`.
  - Tái sử dụng `GeminiEmbeddingProvider` (`src/rag/gemini-embedding-provider.ts`), `GroundedRagPipeline` (`src/rag/pipeline.ts`), và `CivicLawMcpHandler` (`src/mcp/civiclaw-mcp-handler.ts`) thông qua dependency injection tùy chọn (`cacheStore?`).

---

## 2. Thiết kế Key & TTL trong Redis (Data Model)

| Tầng Cache | Định dạng Key | Giá trị lưu (JSON) | TTL mặc định (Cấu hình) | Điều kiện ghi |
| :--- | :--- | :--- | :--- | :--- |
| **Embedding (768d)** | `<prefix>:embed:<corpusVersion>:<sha256(normQuery)>` | `number[]` (768 floats) | `embeddingTtlSeconds` (`604800` = 7 ngày) | Vector hợp lệ, đúng số chiều |
| **Search Chunks** | `<prefix>:search:<corpusVersion>:<domain>:<limit>:<sha256(normQuery)>` | `{ results, topScore, totalMatched }` | `searchTtlSeconds` (`86400` = 24 giờ) | `results.length > 0` |
| **RAG Answer** | `<prefix>:rag:<corpusVersion>:<domain>:<sha256(normQuery)>` | `RagQueryResponse` | `answerTtlSeconds` (`43200` = 12 giờ) | Stateless (`!history && !persona && !rawUserQuery`), `isGrounded === true`, `!fallbackTriggered`, `!degradedMode` |

*Chuẩn hóa `normQuery`:* `query.trim().toLowerCase().replace(/\s+/g, ' ')`.

---

## 3. Ranh giới Bất biến & Bảo mật (Invariants & Red Lines)
1. **Zero Hardcode Secrets & Config:**
   - `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN` chỉ đọc từ `process.env` hoặc đối tượng `UpstashRedisConfig` (không hardcode URL/token trong `src/`).
   - Mọi hằng số (`keyPrefix`, `corpusVersion`, `embeddingTtlSeconds`, `searchTtlSeconds`, `answerTtlSeconds`, `timeoutMs`, `maxInMemoryEntries`) đều tập trung trong `DEFAULT_RAG_CACHE_CONFIG` (`RagCacheConfig`).
2. **Fail-Open Tuyệt đối:**
   - Mọi phương thức `get` / `set` / `del` của `UpstashRedisCacheStore` bọc `try/catch` + `AbortController` timeout (`timeoutMs`). Khi lỗi, log `console.warn` (không log token!) và trả `null` / `void`.
3. **Không Cache PII:**
   - Nếu `RagQueryRequest` có `history` (không rỗng) hoặc `persona` hoặc `rawUserQuery` khác rỗng → **bỏ qua hoàn toàn cả đọc và ghi Answer Cache**.

---

## 4. Program Design: Types, Interfaces & Signatures

### 4.1. `src/cache/types.ts`
```typescript
export interface ICacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  isReady(): boolean;
}

export interface RagCacheConfig {
  enabled?: boolean;
  keyPrefix?: string;
  corpusVersion?: string;
  embeddingTtlSeconds?: number;
  searchTtlSeconds?: number;
  answerTtlSeconds?: number;
  timeoutMs?: number;
  maxInMemoryEntries?: number;
}

export const DEFAULT_RAG_CACHE_CONFIG: Required<RagCacheConfig> = {
  enabled: true,
  keyPrefix: 'civiclaw',
  corpusVersion: 'v1',
  embeddingTtlSeconds: 604800,
  searchTtlSeconds: 86400,
  answerTtlSeconds: 43200,
  timeoutMs: 1500,
  maxInMemoryEntries: 500,
};

export interface UpstashRedisConfig {
  url: string;
  token: string;
  timeoutMs?: number;
}
```

### 4.2. Các lớp & hàm chính
- `src/cache/cache-key.ts`:
  - `normalizeCacheQuery(text: string): string`
  - `buildEmbeddingCacheKey(query: string, config: Required<RagCacheConfig>): string`
  - `buildSearchCacheKey(query: string, domain: string, limit: number, config: Required<RagCacheConfig>): string`
  - `buildRagAnswerCacheKey(query: string, domain: string, config: Required<RagCacheConfig>): string`
- `src/cache/in-memory-cache-store.ts`:
  - `class InMemoryCacheStore implements ICacheStore` (có TTL expiration + LRU cap `maxInMemoryEntries`).
- `src/cache/upstash-redis-cache-store.ts`:
  - `class UpstashRedisCacheStore implements ICacheStore` (gọi Upstash REST pipeline/commands qua `fetch` + `Authorization: Bearer <token>`, Fail-Open).
  - `createCacheStoreFromEnv(config?: RagCacheConfig): ICacheStore` (ưu tiên `UpstashRedisCacheStore` nếu có `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`, ngược lại trả về `InMemoryCacheStore`).
- Tích hợp:
  - `GeminiEmbeddingProvider`: nhận tùy chọn `cacheStore?: ICacheStore` & `cacheConfig?: RagCacheConfig`, kiểm tra `cacheStore.get()` trước khi gọi Gemini API và `cacheStore.set()` sau khi normalize.
  - `GroundedRagPipeline`: nhận tùy chọn `cacheStore?: ICacheStore` & `cacheConfig?: RagCacheConfig`, thêm trường tùy chọn `fromCache?: boolean` trên `RagQueryResponse`.
  - `CivicLawMcpHandler`: nhận `cacheStore?: ICacheStore` & `cacheConfig?: RagCacheConfig` để cache kết quả `search_legal_db`.
  - `src/api/gateway-factory.ts` & `scripts/start-gateway.mjs`: khởi tạo 1 lần bằng `createCacheStoreFromEnv()` và truyền xuống các tầng.

---

## 5. Call Graph (Luồng xử lý RAG có Redis Cache)

```mermaid
flowchart TD
    Q["User Query (Web / MCP)"] --> CheckStateless{"Stateless &<br/>cacheStore ready?"}
    CheckStateless -- "No (có history/persona)" --> Ret["ILegalRetriever.search()"]
    CheckStateless -- "Yes" --> GetAns["cacheStore.get(ragKey)"]
    GetAns -- "Hit" --> OutHit["Return RagQueryResponse (fromCache: true)"]
    GetAns -- "Miss / Redis Error" --> Ret
    Ret --> Gate1{"Lớp 1: topScore >= threshold?"}
    Gate1 -- "No" --> Gap["GapQueue + Fallback (No Cache)"]
    Gate1 -- "Yes" --> LLM["Lớp 2: Strict Prompt + Gemini LLM"]
    LLM --> Verifier["Lớp 3: CitationVerifier"]
    Verifier --> CanCache{"isGrounded && !degraded<br/>&& stateless?"}
    CanCache -- "Yes" --> SetAns["cacheStore.set(ragKey, answerTtlSeconds)"]
    CanCache -- "No" --> Out["Return RagQueryResponse"]
    SetAns --> Out
```
