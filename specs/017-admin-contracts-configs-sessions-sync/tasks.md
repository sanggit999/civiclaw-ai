# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 017

- [x] **Lát 1 (`/contracts` API Match, Không dấu, Lương thử việc 85% & Versioning UI):**
  - Viết TDD tests tại `specs/017-admin-contracts-configs-sessions-sync/tests/admin-sync.test.ts` (kiểm tra `auditContractDirect` gửi `content`/`category`, unwrap `version.auditReport`, không mock khi HTTP 400, `ContractAuditorAgent` bắt được hợp đồng không dấu `90 ngay` & `luong 70%`, và `fetchContractVersions`).
  - Cập nhật `src/contract/*`, `src/api/controllers/contract-controller.ts`, `scripts/start-gateway.mjs`, `admin/lib/api-client.ts`, `admin/app/contracts/page.tsx`.
  - *Kiểm tra:* `npx vitest run specs/017-admin-contracts-configs-sessions-sync/tests/admin-sync.test.ts`

- [x] **Lát 2 (`/configs` Sync 100% với `system_configs`):**
  - Bổ sung kiểm tra `gatewayReloaded` ở `admin/app/api/configs/route.ts` và đồng bộ `search_weights` (5 trường), `min_query_length`, `confidence_threshold`, `stop_words` động tại `admin/app/configs/page.tsx`.
  - *Kiểm tra:* `npx --prefix admin tsc --noEmit && npx vitest run specs/009-web-admin-astryx/tests/admin-api.test.ts`

- [x] **Lát 3 (`/sessions` Citations & StandaloneQuery Display + Toàn trình Verification):**
  - Chuẩn hóa citation schema trong `admin/app/api/sessions/route.ts`, `admin/lib/api-client.ts` và hiển thị tại `admin/app/sessions/page.tsx`.
  - Chạy `npm run build`, `npx --prefix admin tsc --noEmit`, full `npm test`, Code Review Gate độc lập, restart Gateway & sẵn sàng xác minh trên Chrome DevTools MCP rồi đẩy lên `origin/main`.
