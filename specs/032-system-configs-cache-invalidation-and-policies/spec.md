# Bước 1: Product Review — Hoàn thiện Business `system_configs`: Đồng bộ Cache Invalidation, Contract Policies & Tối ưu `/configs` (`specs/032`)

## 1. Vấn đề (Problem Statement)
- **Đối tượng gặp vấn đề:** Quản trị viên vận hành trên Web Admin (`/configs`) và người dùng cuối (Web/Telegram) nhận kết quả từ Gateway `:3001`.
- **Nỗi đau thực tế (Pain Point):**
  1. **Đổi `/configs` nhưng Redis Cache vẫn trả kết quả cũ:** Khi Admin chỉnh `confidence_threshold`, `search_weights`, hay `stop_words` trên `/configs`, `LegalSearchEngine` hot-reload ngay nhưng Upstash Redis (Spec 030) vẫn giữ cache theo `corpusVersion = "v1"` cho tới hết TTL (12–24 giờ).
  2. **`contract_policy_*` & `chat_persona` bị bỏ ngỏ trên `/configs`:** Backend (`SupabaseContractPolicyProvider` và `loadSearchSettingsFromSupabase`) đã hỗ trợ đọc `contract_policy_rental`, `contract_policy_labor`, `contract_policy_civil` và `chat_persona` từ `public.system_configs`, nhưng DB chưa có bản ghi mẫu và `admin/app/api/configs/route.ts` đang chặn cập nhật.
  3. **Bấm Lưu 1 lần nhưng bắn 5 lần `reload-config`:** `admin/app/configs/page.tsx` gọi `Promise.all` nhiều `PUT /api/configs` song song, khiến `:3001` bị gọi `/api/v1/search/reload-config` lặp lại nhiều lần không cần thiết.

---

## 2. Hành vi mong muốn (Desired Behavior)
1. **Tự động vô hiệu hóa Redis Cache khi Hot-Reload (`corpusVersion` Bump):**
   - Khi `POST /api/v1/search/reload-config` nạp lại cấu hình thành công, Gateway tự động cập nhật `corpusVersion` (ví dụ `v1-<timestamp>` hoặc tăng version dùng chung) trên `RagCacheConfig` cho `GroundedRagPipeline`, `GeminiEmbeddingProvider` và `CivicLawMcpHandler` — giúp thay đổi cấu hình có hiệu lực **ngay lập tức** mà không cần `KEYS *` / `FLUSHDB`.
2. **Gom Reload 1 lần duy nhất từ Web Admin `/configs`:**
   - `PUT /api/configs` hỗ trợ tham số `skipReload?: boolean`. Khi `/configs` lưu nhiều key một lúc, chỉ request cuối (hoặc endpoint reload riêng) gọi `reload-config` đúng **1 lần**.
3. **Quản trị `contract_policy_*` & `chat_persona` trên `system_configs` & `/configs`:**
   - Seed idempotent 4 bản ghi (`contract_policy_rental`, `contract_policy_labor`, `contract_policy_civil`, `chat_persona`) vào `public.system_configs`.
   - Mở khóa và validate các key này trong `admin/app/api/configs/route.ts`, hiển thị giao diện chỉnh sửa gọn gàng trên `/configs`.

---

## 3. Bản dựng Luồng Xử Lý (Mock-up)

```text
Admin (/configs)
  ├── Lưu N keys (skipReload: true cho N-1 key đầu, skipReload: false ở key cuối)
  ▼
/api/configs (PUT) ──> Supabase public.system_configs (Upsert)
  │ (chỉ gọi 1 lần ở key cuối)
  ▼
Gateway :3001 POST /api/v1/search/reload-config
  ├── LegalSearchEngine.updateConfig(...)
  ├── GeminiLlmProvider.setDefaultMaxOutputTokens(...)
  └── cacheConfig.corpusVersion = nextVersion (tức thì vô hiệu cache cũ trên Upstash Redis!)
```

---

## 4. Tiêu chí Nghiệm thu BDD (Given-When-Then)

### Kịch bản 1: Hot-reload cấu hình tự động vô hiệu Redis Cache cũ
- **Given** `GroundedRagPipeline` / `CivicLawMcpHandler` đã cache kết quả ở `corpusVersion = "v1"`.
- **When** `SearchController.handleReloadConfig()` chạy thành công.
- **Then** `corpusVersion` của `cacheConfig` được cập nhật sang phiên bản mới và lần truy vấn tiếp theo tạo cache key mới (Cache Miss), không dùng dữ liệu cũ trước khi đổi cấu hình.

### Kịch bản 2: Lưu hàng loạt trên `/configs` chỉ gọi `reload-config` đúng 1 lần
- **Given** Admin bấm **Lưu thay đổi cấu hình** trên `/configs` với nhiều key.
- **When** gửi `PUT /api/configs` kèm `skipReload: true` cho các key đầu và `skipReload: false` cho key cuối.
- **Then** chỉ có **1 lần** gọi `POST /api/v1/search/reload-config` tới Gateway `:3001`.

### Kịch bản 3: Validate & Cập nhật `contract_policy_*` và `chat_persona` qua `/api/configs`
- **Given** Admin gửi `PUT /api/configs` với key `contract_policy_labor` hoặc `chat_persona`.
- **When** payload hợp lệ (hoặc sai kiểu dữ liệu).
- **Then** payload hợp lệ được upsert thành công vào `system_configs`; payload sai (ví dụ `assistantPronoun` rỗng hoặc ngưỡng âm) bị chặn với HTTP `400`.
