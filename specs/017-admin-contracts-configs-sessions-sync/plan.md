# Bước 2 & 3: Kế hoạch Kỹ thuật — Spec 017

## A. Kiến trúc & Hợp đồng Component
1. **Contract Audit & Versioning (`/contracts`):**
   - `admin/lib/api-client.ts`:
     - `auditContractDirect(contractText, contractType, options?: { documentId?: string; title?: string })`: gửi `{ content, category, documentId, title }` tới `POST /contracts/audit`; map đầy đủ `data.version.auditReport`, `data.document`, `data.version.versionNumber`, `data.comparison`; chặn fallback giả khi gặp `HttpError >= 400`.
     - `fetchContractVersions(documentId)`: gọi `GET /contracts/versions?documentId=...`.
   - `src/api/controllers/contract-controller.ts`: Chấp nhận chuẩn `{ content, category }` và ánh xạ an toàn các biến thể legacy (`contractText`, `contractType`).
   - `src/contract/*`: Chuẩn hóa tìm kiếm không dấu (`removeVietnameseDiacritics`) trong `clause-segmenter.ts`, `statutory-limit-checker.ts`, `clause-verifier.ts`, `mandatory-clause-checker.ts`; bổ sung metric `probation_salary_min` (`threshold: 85`, `Điều 26 Bộ luật Lao động 2019`) trong `policy-types.ts`, `policy-provider.ts`, `statutory-limit-checker.ts`.
   - `scripts/start-gateway.mjs`: Khởi tạo `ContractAuditorAgent` với `{ searchEngine, llmProvider }` truyền vào `ContractLifecycleManager`.
   - `admin/app/contracts/page.tsx`: Hiển thị Banner lỗi, `missingClauses`, nút xem lịch sử phiên bản & kiểm toán tiếp phiên bản mới cho cùng `documentId`.

2. **System Configs (`/configs`):**
   - `admin/app/api/configs/route.ts`: Dùng `upsert` trên `system_configs`, trả thêm `gatewayReloaded: boolean`.
   - `admin/app/configs/page.tsx`: Render form 4 mục khớp DB (`search_weights` 5 trường, `confidence_threshold`, `min_query_length`, `stop_words` động 100%).

3. **Sessions Audit (`/sessions`):**
   - `admin/app/api/sessions/route.ts` & `admin/lib/api-client.ts`: Hỗ trợ cả schema `GroundedCitation` (`fullReference`, `docNumber`, `article`, `clause`, `point`) lẫn legacy (`documentNumber`, `articleNumber`, `clauseNumber`).
   - `admin/app/sessions/page.tsx`: Hiển thị `fullReference` và `standaloneQuery`.
