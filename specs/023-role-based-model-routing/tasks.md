# Tasks 023: Lát Cắt Dọc Tách Model Theo Vai Trò

- [x] **t1 (Lát 1 - ModelRegistry & Cô lập Circuit Breaker):** Cài đặt `src/rag/model-registry.ts` với 3 LLM roles (`ROUTER_REWRITE`, `RAG_SYNTHESIS`, `CONTRACT_AUDITOR`) + `EMBEDDING`, đọc `.env` không hardcode, cô lập hoàn toàn Circuit Breaker giữa các role.
- [x] **t2 (Lát 2 - Tích hợp Gateway, Eval & Health Telemetry):** Nối `ModelRegistry` vào `scripts/start-gateway.mjs`, `scripts/run-eval.mjs`, `src/api/controllers/health-controller.ts`, `.env.example`, và hiển thị phân bổ model theo vai trò trên `admin/app/page.tsx`.
- [x] **t3 (Lát 3 - Verification & Code Review Gate):** Viết kiểm thử `specs/023-role-based-model-routing/tests/model-registry.test.ts`, chạy pass `npm run build`, `admin tsc`, `npm test`, `npm run eval`, qua Code Review Gate trước khi chuyển tiếp Spec 024.
