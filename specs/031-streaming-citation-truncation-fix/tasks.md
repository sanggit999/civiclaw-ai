# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 031

### Lát cắt 1: `GeminiLlmProvider` Config `maxOutputTokens` (`system_configs`) & Chống ngoặc `[` lơ lửng
- [x] `t1.1: Mở rộng LlmGenerateResult (src/rag/types.ts) thêm finishReason?: string và thêm defaultMaxOutputTokens (4096) vào GeminiProviderConfig + hỗ trợ key llm_max_output_tokens trong src/search/config-loader.ts`
- [x] `t1.2: Viết Unit Test trong specs/031-streaming-citation-truncation-fix/tests/streaming-truncation.test.ts (Test ĐỎ: kiểm tra maxOutputTokens từ config / system_configs, trả finishReason, và làm sạch ngoặc "[" mở dở khi MAX_TOKENS)`
- [x] `t1.3: Cài đặt trong src/rag/gemini-llm-provider.ts & wiring trong scripts/start-gateway.mjs để test XANH`
*👉 Lệnh kiểm tra Lát 1:* `npm test -- specs/031-streaming-citation-truncation-fix/tests/streaming-truncation.test.ts -t "GeminiLlmProvider"`

### Lát cắt 2: Toàn vẹn SSE Stream & Hot-Reload `llm_max_output_tokens` trên Web Admin `/configs`
- [x] `t2.1: Viết Unit Test cho ChatController.handleChatStream() (done event chứa answer), SearchController.handleReloadConfig() (hot-reload llm_max_output_tokens), và streamChatMessage() (buffer chứa nhiều frame cuối + đối soát donePayload.answer) (Test ĐỎ)`
- [x] `t2.2: Cập nhật src/api/controllers/chat-controller.ts, src/api/controllers/search-controller.ts, src/api/gateway-factory.ts, admin/lib/api-client.ts, admin/app/api/configs/route.ts và admin/app/configs/page.tsx để test XANH`
- [x] `t2.3: Tạo specs/031-streaming-citation-truncation-fix/schema.sql (idempotent INSERT llm_max_output_tokens = 4096 vào public.system_configs) và chạy npm run build && npm test`
- [x] `t2.4: Kích hoạt Code Review độc lập (/code-review)`
*👉 Lệnh kiểm tra Lát 2:* `npm run build && npm test`
