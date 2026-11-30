# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 020

- [x] **Lát 1 (Unified Tool `audit_contract_clause` trong `CivicLawAgent`):**
  - Cập nhật `src/agent/types.ts`, `src/agent/civic-law-agent.ts`, `scripts/start-gateway.mjs`.
  - Viết TDD tests trong `specs/020-unified-agentic-ai-and-sse-trace/tests/unified-agentic.test.ts` chứng minh điều khoản hợp đồng gửi qua Chat kích hoạt `audit_contract_clause` bằng `rawUserQuery` (bắt đúng bẫy thử việc 90 ngày / thuê nhà <30 ngày), còn câu hỏi pháp lý thường vẫn đi `search_legal_code`.
  - *Kiểm tra:* `npx vitest run specs/020-unified-agentic-ai-and-sse-trace/tests/unified-agentic.test.ts`

- [x] **Lát 2 (Bounded Multi-Query Decomposition):**
  - Thêm `enableMultiQueryDecomposition` & `maxSubQueries` vào `CivicLawAgentOptions` và `decomposeMultiIntentQuery` trong `src/agent/civic-law-agent.ts`.
  - Viết TDD tests cho câu hỏi so sánh 2 chủ thể & câu hỏi ghép 2 vế (gộp trích dẫn không trùng lặp, giữ giới hạn `<= maxSubQueries`, fallback an toàn khi LLM lỗi).
  - *Kiểm tra:* `npx vitest run specs/020-unified-agentic-ai-and-sse-trace/tests/unified-agentic.test.ts`

- [x] **Lát 3 (Real SSE Progress Trace & Client SSE Stream):**
  - Thêm `onProgress` vào `CivicLawAgentRequest`, `ContextualRagRequest`, `ContextualRagPipeline`, `ChatController.handleChatStream()` (gồm `thoughtTrace` ở `done`), và SSE stream parser thật trong `admin/lib/api-client.ts`.
  - Viết TDD tests xác minh SSE streaming phát đủ chuỗi `progress` events thực tế + `thoughtTrace` + parser phía client hoạt động đúng và vẫn giữ tương thích Spec 011.
  - Chạy `npm run build`, `npx --prefix admin tsc --noEmit`, full `npm test`, `npm run eval`, Code Review Gate độc lập, Live Chrome `/chat`, rồi commit & push `origin/main`.
