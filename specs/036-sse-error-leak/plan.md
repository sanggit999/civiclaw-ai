# Plan 036

Sửa nguyên nhân gốc ở `src/api/sse-writer.ts`: `sendError` ghi log rồi gửi hằng `SSE_ERROR_MESSAGE`. Giữ nguyên chữ ký hàm và hình dạng `{ message }` mà `admin/lib/api-client.ts` đang đọc.

`src/agent/civic-law-agent.ts` làm tương tự cho lỗi công cụ, vì `thoughtTrace` đi ra trong `done`.

```mermaid
graph LR
  C[ChatController.handleChatStream] -->|lỗi| W[SseStreamWriter.sendError]
  W --> L[console.error]
  W --> K[client: message chung]
```
