# Tasks 025: Lát Cắt Dọc Agentic Contract Version Diff

- [x] **t1 (Lát 1 - API Gateway Endpoint):** Cài đặt `ContractController.handleCompareVersions` và route `GET /api/v1/contracts/compare` trong `src/api/gateway-factory.ts`.
- [x] **t2 (Lát 2 - Agent Tool `compare_contract_versions`):** Thêm tool `compare_contract_versions` và nhận diện ý định so sánh phiên bản hợp đồng vào `CivicLawAgent`, bypass `SinglePassLlmInputRouter`, nối `versionStore` tại `scripts/start-gateway.mjs`.
- [x] **t3 (Lát 3 - Admin UI Version Diff Viewer):** Thêm `compareContractVersions()` trong `admin/lib/api-client.ts` và giao diện chọn/so sánh 2 phiên bản trên `admin/app/contracts/page.tsx`.
- [x] **t4 (Lát 4 - Tests & Code Review Gate):** Viết `specs/025-agentic-contract-version-diff/tests/version-compare.test.ts`, chạy full `build`, `admin tsc`, `admin build`, `npm test`, `npm run eval`, và vượt qua Code Review Gate.
