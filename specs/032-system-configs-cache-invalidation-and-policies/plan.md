# Bước 2 & Bước 3: Kiến trúc & Program Design — Spec 032

## 1. Thiết kế Tối giản (Ponytail Reuse)
- **Shared Mutable `ResolvedRagCacheConfig` (`src/cache/types.ts`):**
  - `GroundedRagPipeline`, `GeminiEmbeddingProvider`, `CivicLawMcpHandler` cùng chia sẻ 1 object `cacheConfig` được khởi tạo từ `resolveRagCacheConfig()` trong `scripts/start-gateway.mjs`.
  - Khi `SearchController.handleReloadConfig()` chạy thành công, `onConfigReloaded` cập nhật trực tiếp `cacheConfig.corpusVersion = buildNextCacheVersion(baseVersion)` → cả 3 tầng cache (Embedding, Search, RAG Answer) lập tức chuyển sang namespace key mới, không cần `KEYS *`.
- **Batch Save + Single Reload (`admin/app/api/configs/route.ts` & `admin/app/configs/page.tsx`):**
  - `PUT /api/configs` đọc `skipReload?: boolean` từ body: nếu `skipReload === true`, bỏ qua bước gọi `resolveGatewayReloadUrl()`.
  - `admin/app/configs/page.tsx` lưu toàn bộ các key với `skipReload: true`, sau đó gọi key cuối (hoặc 1 lần `skipReload: false`) để trigger `reload-config` đúng 1 lần.
- **Mở khóa `contract_policy_*` & `chat_persona` (`admin/app/api/configs/route.ts` & `admin/app/configs/page.tsx`):**
  - Thêm `contract_policy_rental`, `contract_policy_labor`, `contract_policy_civil`, `chat_persona` vào `ALLOWED_CONFIG_KEYS` kèm validator chặt chẽ.
  - Tạo `specs/032-system-configs-cache-invalidation-and-policies/schema.sql` seed idempotent từ `DEFAULT_CONTRACT_POLICIES` và `DEFAULT_CONVERSATION_PERSONA`.

## 2. Call Graph
```mermaid
flowchart LR
    UI["/configs Page"] -->|"N-1 PUT (skipReload:true) + 1 PUT (skipReload:false)"| API["/api/configs"]
    API -->|"Upsert"| DB["Supabase system_configs"]
    API -->|"1x POST"| Reload["SearchController.handleReloadConfig"]
    Reload -->|"Update"| Engine["LegalSearchEngine & GeminiLlmProvider"]
    Reload -->|"Bump corpusVersion"| CacheCfg["Shared RagCacheConfig"]
```
