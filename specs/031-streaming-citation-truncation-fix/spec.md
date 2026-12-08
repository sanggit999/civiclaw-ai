# Bước 1: Product Review — Khắc phục Lỗi Cắt Cụt Câu Cuối Khi Streaming & Trích dẫn Lơ Lửng (`specs/031`)

## 1. Vấn đề (Problem Statement)
- **Đối tượng gặp vấn đề:** Công dân và Quản trị viên sử dụng Chat Playground (`http://localhost:3000/chat`) gọi qua `POST /api/v1/chat/stream`.
- **Nỗi đau thực tế (Pain Point — quan sát trực tiếp khi test E2E):**
  Khi gửi câu hỏi *"Vượt đèn đỏ xe máy phạt bao nhiêu?"* trên `/chat`, câu trả lời hiển thị vẫn đúng phần mức phạt chính nhưng **câu cuối cùng bị cắt cụt giữa chừng**, ví dụ:
  - Lượt 1: `"...các lỗi vi phạm giao thông khác khi"`
  - Lượt 2: `"...theo quy định tại phần mở đầu của ["`
- **Nguyên nhân gốc rễ đã xác định trong mã nguồn:**
  1. **`maxOutputTokens` mặc định thấp & không kiểm tra `finishReason` (`src/rag/gemini-llm-provider.ts`):** `GeminiLlmProvider.generate()` đang đặt cứng `maxOutputTokens: options?.maxOutputTokens ?? 2048` và hoàn toàn bỏ qua `candidate?.finishReason` (`MAX_TOKENS`). Với các model Gemini mới (tính cả thinking tokens hoặc câu trả lời tiếng Việt nhiều trích dẫn), `2048` dễ chạm trần khiến văn bản bị cắt giữa câu hoặc giữa dấu `[`.
  2. **Đồng bộ SSE `done` payload & `buffer` kết thúc (`src/api/controllers/chat-controller.ts` & `admin/lib/api-client.ts`):**
     - `ChatController.handleChatStream()` gửi các `token` chunk 20 ký tự nhưng sự kiện `done` không kèm `answer` chuẩn để client đối soát khi kết thúc stream.
     - Trong `admin/lib/api-client.ts`, khi `reader.read()` trả `done: true`, phần `tail` ghép vào `buffer` không chạy `split(/\r?\n\r?\n/)` lần cuối (nếu `buffer` còn 2 frame cuối dính nhau thì `handleEvent(buffer)` có thể làm sót frame cuối).

---

## 2. Hành vi mong muốn (Desired Behavior)
1. **Cấu hình động `llm_max_output_tokens` qua bảng `public.system_configs` & Web Admin `/configs`:**
   - Hỗ trợ key `llm_max_output_tokens` trong bảng `public.system_configs` (mặc định `4096`, kiểm tra hợp lệ `256..32768`), nạp khi Gateway khởi động và **hot-reload ngay** qua `POST /api/v1/search/reload-config` khi Admin cập nhật trên `/configs`.
   - Mở khóa `llm_max_output_tokens` trong `admin/app/api/configs/route.ts` và hiển thị ô chỉnh trực tiếp trên `admin/app/configs/page.tsx`.
   - `GeminiLlmProvider` dùng giá trị cấu hình này thay cho số cứng `2048`, đồng thời trả về `finishReason` trong `LlmGenerateResult`. Nếu `finishReason === 'MAX_TOKENS'` và câu trả lời kết thúc lơ lửng (ví dụ mở `[` chưa đóng `]`), dọn sạch phần ngoặc lơ lửng để không hiển thị chuỗi vỡ `"của ["` ra UI.
2. **Bảo toàn 100% nội dung qua SSE Stream:**
   - `ChatController.handleChatStream()` gửi kèm `answer` (hoặc checksum/độ dài) trong sự kiện `done`.
   - `admin/lib/api-client.ts` parse hết toàn bộ frame còn lại trong `buffer` khi `done: true` và đối soát với `donePayload.answer` để đảm bảo câu chữ trên UI khớp 100% với `result.answer` từ Gateway.

---

## 3. Bản dựng Luồng Xử Lý (Mock-up)

```text
Gemini API (finishReason: STOP / MAX_TOKENS)
   │
   ▼
GeminiLlmProvider (defaultMaxOutputTokens: 4096 từ Config)
   ├── Nếu còn mở "[" chưa đóng -> Sanitize / bỏ đoạn ngoặc dở
   ▼
ChatController.handleChatStream()
   ├── event: token (20-char chunks)
   └── event: done { ..., answer: result.answer }
   │
   ▼
admin/lib/api-client.ts (SSE Reader)
   ├── Flush toàn bộ frame còn trong buffer khi done=true
   └── Reconcile: nếu accumulatedAnswer !== donePayload.answer -> dùng bản đầy đủ
```

---

## 4. Làm rõ Yêu cầu (Clarify)
- [x] **Q1 (Phạm vi):** Sửa cả 2 đầu — `GeminiLlmProvider` (`maxOutputTokens` cấu hình + `finishReason` + chống ngoặc `[` lơ lửng) và SSE `done` reconciliation (`chat-controller.ts` + `admin/lib/api-client.ts`).
- [x] **Q2 (Tương thích ngược):** Giữ nguyên toàn bộ signature hiện có của `ILlmProvider` và các event SSE cũ (`progress`, `citations`, `token`, `done`).

---

## 5. Tiêu chí Nghiệm thu BDD (Given-When-Then)

### Kịch bản 1: Không hardcode `maxOutputTokens` và ghi nhận `finishReason`
- **Given** `GeminiLlmProvider` được cấu hình `defaultMaxOutputTokens` (mặc định `4096`, có thể override qua config).
- **When** gọi `generate()` và Gemini trả về `candidates[0].finishReason = 'STOP'` hoặc `'MAX_TOKENS'`.
- **Then** `LlmGenerateResult` chứa `finishReason`, và request gửi lên Gemini dùng đúng `maxOutputTokens` từ config.

### Kịch bản 2: Làm sạch trích dẫn ngoặc `[` bị cắt dở
- **Given** chuỗi trả về từ LLM kết thúc bằng dấu ngoặc mở chưa đóng như `"...theo quy định tại phần mở đầu của ["`.
- **When** đi qua bộ chuẩn hóa đầu ra trước khi trả cho người dùng.
- **Then** phần ngoặc lơ lửng `[` được dọn sạch an toàn (không để lại `[` trơ trọi trên UI).

### Kịch bản 3: Bảo toàn 100% nội dung qua SSE Stream (`handleChatStream` & `streamChatMessage`)
- **Given** `ChatController.handleChatStream()` phát nhiều frame `token` kết thúc bằng `done` (có `answer`).
- **When** `streamChatMessage()` đọc luồng SSE (kể cả khi 2 frame cuối nằm chung trong chunk cuối trước `done: true`).
- **Then** toàn bộ frame được parse đủ và chuỗi cuối cùng trả về khớp 100% với `result.answer`.
