# Bước 2 & Bước 3: Kiến trúc & Program Design — Spec 031

## 1. Thành phần Liên quan (Tái sử dụng theo Ponytail)
- `src/rag/types.ts`: Mở rộng `LlmGenerateResult` thêm `finishReason?: string` (tùy chọn, tương thích ngược 100%).
- `src/rag/gemini-llm-provider.ts`:
  - Thêm `defaultMaxOutputTokens: 4096` vào `GeminiProviderConfig` / `DEFAULT_GEMINI_CONFIG` và hàm `setDefaultMaxOutputTokens(tokens)` để cập nhật động khi nạp `system_configs`.
  - Đọc `candidate?.finishReason`, và áp dụng helper `sanitizeDanglingBracket(text: string)` khi `finishReason === 'MAX_TOKENS'` (hoặc khi text kết thúc bằng `[...` chưa đóng `]`).
- `src/search/config-loader.ts` & `scripts/start-gateway.mjs` & `src/api/controllers/search-controller.ts`:
  - Nạp thêm key `llm_max_output_tokens` (tùy chọn, validate số nguyên trong khoảng `256..32768`) từ bảng `public.system_configs` trên Supabase qua `loadSearchSettingsFromSupabase()`.
  - Truyền vào `GeminiLlmProvider` khi khởi động Gateway và cập nhật nóng khi `POST /api/v1/search/reload-config` chạy.
- `admin/app/api/configs/route.ts` & `admin/app/configs/page.tsx`:
  - Bổ sung `'llm_max_output_tokens'` vào `ALLOWED_CONFIG_KEYS` + `validateConfigEntry` (số nguyên `256..32768`) và hiển thị trường chỉnh `llm_max_output_tokens` trên `/configs`.
- `src/api/controllers/chat-controller.ts`:
  - Gửi `answer: result.answer` trong `sse.sendEvent('done', { ... })`.
- `admin/lib/api-client.ts`:
  - Khi `done: true`, sau khi nối `tail`, chạy `split(/\r?\n\r?\n/)` để xử lý hết mọi frame còn lại trong `buffer`.
  - Nếu `donePayload.answer` có và khác `accumulatedAnswer` (trường hợp mất/thiếu token cuối), gọi `onToken` phần bù hoặc trả về `donePayload.answer`.

## 2. Ranh giới Bất biến (Invariants)
- Không hardcode số ma thuật `2048` trong `generate()`.
- Không thay đổi logic kiểm chứng `RegexCitationVerifier` (chỉ dọn ngoặc `[` mở dở ở cuối chuỗi khi bị cắt cụt).
- Giữ nguyên định dạng SSE event hiện tại để không phá vỡ các client hoặc test ở Spec 008 / Spec 011 / Spec 020.

## 3. Call Graph
```mermaid
flowchart LR
    G["Gemini API"] --> P["GeminiLlmProvider.generate()"]
    P -->|"sanitizeDanglingBracket if truncated"| A["CivicLawAgent"]
    A --> CC["ChatController.handleChatStream()"]
    CC -->|"token chunks + done.answer"| SSE["admin/lib/api-client.ts"]
    SSE -->|"flush all frames + reconcile"| UI["/chat UI"]
```
