# Plan 025: Kiến Trúc `compare_contract_versions` & Diff UI

## 1. Hợp đồng Thành phần
1. **Gateway (`src/api/controllers/contract-controller.ts` & `src/api/gateway-factory.ts`):**
   - `ContractController.handleCompareVersions(req, res)`:
     - Parse `documentId`, `v1`, `v2` từ query string.
     - Validate `documentId` không rỗng; nếu `v1`/`v2` được truyền thì phải là số nguyên dương.
     - Nếu `v1` hoặc `v2` bỏ trống: gọi `versionStore.listVersions(documentId)` (sắp xếp theo `versionNumber`), cần `>= 2` phiên bản và lấy `versions[len - 2]` vs `versions[len - 1]`.
     - Nếu truyền đủ `v1`, `v2`: gọi `getVersion(documentId, v1)` & `getVersion(documentId, v2)`. Trả `404` nếu không tồn tại.
     - Gọi `VersionDiffEngine.compareVersions(ver1, ver2)` và trả JSON `{ success: true, data: { documentId, documentTitle, comparison } }`.
   - Đăng ký route `GET /api/v1/contracts/compare` trong `createApiGateway()`.
2. **Agent Tool (`src/agent/types.ts`, `src/agent/civic-law-agent.ts`, `scripts/start-gateway.mjs`):**
   - Bổ sung `'compare_contract_versions'` vào `AgentToolName`.
   - Bổ sung `versionStore?: IContractVersionStore` vào `CivicLawAgentDependencies` (nối từ `start-gateway.mjs`).
   - Helper `extractContractCompareInput(text)` nhận diện ý định so sánh hợp đồng kèm `documentId` (UUID hoặc `doc-...`) và số phiên bản tùy chọn (`bản 1`, `v1`, `version 2`...).
   - Tool `compare_contract_versions` đọc `versionStore`, chạy `VersionDiffEngine.compareVersions(...)`, trả câu trả lời Markdown có cấu trúc + trích dẫn điều luật từ `resolvedViolations` và `newViolations`.
3. **Web Admin UI (`admin/lib/api-client.ts`, `admin/app/contracts/page.tsx`):**
   - Interface `ContractVersionComparison` và hàm `compareContractVersions(documentId, v1?, v2?)` dùng `httpClient.get` (chế độ graceful fallback nếu Gateway lỗi trả về `errorMessage`).
   - Nâng cấp card `Lịch Sử Phiên Bản Kiểm Toán` trên `/contracts`: dropdown chọn `v1` & `v2`, nút `So Sánh Phiên Bản (Diff)`, thẻ hiển thị `status`, `scoreDelta`, `summary`, danh sách điều khoản đã khắc phục & mới phát sinh.
