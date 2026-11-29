# Kế hoạch Kiến trúc & Thiết kế Chi tiết — Spec 019

## Bước 2: Kiến trúc & Hợp đồng Component (System Architecture)

### 1. Eval Harness (`src/eval/`)
- **`src/eval/types.ts`:** Định nghĩa `GoldenRetrievalCase`, `GoldenContractCase`, `EvalRunnerOptions`, `EvalReport` (`retrieval`, `contractAudit`, `liveRag`, `passedThresholds`, `caseResults`).
- **`src/eval/golden-dataset.ts`:** Chứa `DEFAULT_GOLDEN_RETRIEVAL_CASES` (phủ 5 văn bản hiện có trong `data/processed/` + câu ngoài phạm vi) và `DEFAULT_GOLDEN_CONTRACT_CASES` (phủ cả trap đỏ/vàng lẫn điều khoản `GREEN_SAFE` trên `labor`, `rental`, `civil_loan`).
- **`src/eval/eval-runner.ts`:** Lớp `EvalRunner` nhận `LegalSearchEngine`, `ContractAuditorAgent`, optional `IRagPipeline` và `EvalRunnerOptions`. Hỗ trợ inject dataset tùy biến để unit test chạy độc lập hoàn toàn với dữ liệu đĩa.
- **`scripts/run-eval.mjs`:** Nạp `4.715` chunks từ `data/processed/`, chạy `EvalRunner`, in bảng tóm tắt ra console và exit non-zero nếu dưới ngưỡng chất lượng. Hỗ trợ cờ `--live` (chạy thêm RAG live với `throttleMs` mặc định `1500ms`).

### 2. LLM Circuit Breaker (`src/rag/gemini-llm-provider.ts`)
- Bổ sung trực tiếp state machine `CLOSED | OPEN | HALF_OPEN` vào `GeminiLlmProvider` (Ponytail Rung 7: không tạo class wrapper trung gian dư thừa).
- `GeminiConfig` thêm optional: `circuitFailureThreshold` (default `3`), `circuitCooldownMs` (default `30000`), `nowFn` (default `Date.now` để test thời gian tất định không cần `sleep`).
- Lưu ý: Khi model chính fail nhưng `fallbackModel` thành công trong cùng lượt `generate()`, Circuit Breaker coi lượt đó **thành công** và reset `consecutiveFailures = 0`. Chỉ tính 1 lần thất bại khi cả model chính lẫn fallback đều fail bằng `429`/`503`/Timeout/Network error (không mở mạch vì lỗi `400`/`401` cấu hình).

### 3. Health Alignment (`src/api/controllers/health-controller.ts`, `src/api/gateway-factory.ts`, `scripts/start-gateway.mjs`)
- `HealthController` nhận tham số thứ 2 tùy chọn `options?: HealthControllerOptions` (`llmModel`, `fallbackModel`, `getCircuitState`) để giữ tương thích 100% với các test cũ gọi `new HealthController()` hoặc `new HealthController(supabaseClient)`.

---

## Bước 3: Thiết kế Giao diện TypeScript & Call Graph

```mermaid
flowchart TD
    G[GET /api/v1/health] --> HC[HealthController]
    HC -->|getCircuitState| GP[GeminiLlmProvider]
    GP -->|CLOSED / HALF_OPEN| API[Gemini REST API]
    GP -->|OPEN fail-fast| RAG[GroundedRagPipeline]
    RAG -->|Catch error| EXT[Extractive Grounded Fallback]
    CLI[npm run eval] --> ER[EvalRunner]
    ER --> SE[LegalSearchEngine]
    ER --> CA[ContractAuditorAgent]
    ER -->|Live mode + throttleMs| RAG
```

### Quy chuẩn Anti-Hardcode & Invariants
- Mọi ngưỡng Eval (`minRecallAtK`, `minContractPrecision`, `minContractRecall`, `defaultTopK`, `throttleMs`) và cấu hình Circuit (`circuitFailureThreshold`, `circuitCooldownMs`) đều tập trung trong `DEFAULT_EVAL_OPTIONS` / `DEFAULT_GEMINI_CONFIG` và cho phép ghi đè qua options/env.
- Không hardcode `GEMINI_MODEL` tại `HealthController`; ưu tiên `options.llmModel -> getCircuitState().modelName -> process.env.GEMINI_MODEL -> DEFAULT_GEMINI_CONFIG.modelName`.
