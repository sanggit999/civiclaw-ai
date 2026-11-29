# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 019

- [x] **Lát 1 (Golden Eval Harness Offline & Live Throttle):**
  - Tạo `src/eval/types.ts`, `src/eval/golden-dataset.ts`, `src/eval/eval-runner.ts`, và CLI `scripts/run-eval.mjs` + scripts `eval` / `eval:live` trong `package.json`.
  - Viết TDD tests tại `specs/019-eval-harness-and-circuit-breaker/tests/eval-and-breaker.test.ts` kiểm chứng: tính Recall@K / MRR / Out-of-Scope, Contract Audit Precision/Recall, kiểm tra ngưỡng fail/pass, và Live Eval có throttle.
  - *Kiểm tra:* `npx vitest run specs/019-eval-harness-and-circuit-breaker/tests/eval-and-breaker.test.ts`

- [x] **Lát 2 (Runtime LLM Circuit Breaker & Health Model Sync):**
  - Cập nhật `src/rag/gemini-llm-provider.ts` (Circuit Breaker `CLOSED -> OPEN -> HALF_OPEN`, failover `429`/`503`/Timeout, inject `nowFn` cho test tất định).
  - Cập nhật `src/api/controllers/health-controller.ts`, `src/api/gateway-factory.ts`, `scripts/start-gateway.mjs` để `/api/v1/health` báo đúng `llm.model`, `llm.fallbackModel`, `llm.circuitState`.
  - Bổ sung TDD tests cho Circuit Breaker state transitions, Extractive Fallback tích hợp trong `GroundedRagPipeline`, và `HealthController`.
  - *Kiểm tra:* `npm run build && npx --prefix admin tsc --noEmit && npm test && npm run eval`

- [x] **Lát 3 (Code Review Gate & Git Sync):**
  - Chạy Code Review Gate độc lập, xử lý sạch Critical/Important, verify toàn bộ tests & `npm run eval`, rồi commit & push `origin/main`.
