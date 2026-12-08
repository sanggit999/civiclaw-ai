# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 032

### Lát cắt 1: Cache Invalidation khi Hot-Reload (`corpusVersion` Bump)
- [x] `t1.1: Viết Unit Test trong specs/032-system-configs-cache-invalidation-and-policies/tests/system-configs-enhancements.test.ts (Test ĐỎ: handleReloadConfig() tự động đổi corpusVersion trên shared cacheConfig khiến GroundedRagPipeline/MCP miss cache cũ)`
- [x] `t1.2: Cập nhật src/api/controllers/search-controller.ts, src/rag/pipeline.ts, src/rag/gemini-embedding-provider.ts, src/mcp/civiclaw-mcp-handler.ts, scripts/start-gateway.mjs để dùng chung live cacheConfig reference và bump corpusVersion khi reload-config`
*👉 Lệnh kiểm tra Lát 1:* `npm test -- specs/032-system-configs-cache-invalidation-and-policies/tests/system-configs-enhancements.test.ts -t "Cache Invalidation"`

### Lát cắt 2: Single Reload, `chat_persona` & `contract_policy_*` trên `/configs` & `schema.sql`
- [x] `t2.1: Tạo specs/032-system-configs-cache-invalidation-and-policies/schema.sql (idempotent seed contract_policy_rental, contract_policy_labor, contract_policy_civil, chat_persona)`
- [x] `t2.2: Viết Unit Test kiểm tra validateConfigEntry & skipReload trong admin/app/api/configs/route.ts (Test ĐỎ)`
- [x] `t2.3: Cập nhật admin/app/api/configs/route.ts, admin/lib/api-client.ts, và admin/app/configs/page.tsx (hỗ trợ skipReload, chat_persona, và contract_policy_* JSON/fields)`
- [x] `t2.4: Chạy npm run build && npx --prefix admin tsc --noEmit && npm test`
- [x] `t2.5: Kích hoạt Code Review độc lập (/code-review)`
*👉 Lệnh kiểm tra Lát 2:* `npm run build && npx --prefix admin tsc --noEmit && npm test`
