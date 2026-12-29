# Plan 033

- `IGapRecorder.storageTarget`: mỗi adapter tự khai nơi lưu (`src/rag/types.ts`, `src/rag/pipeline.ts`).
- `CivicLawMcpHandler.handleReportLegalGap` dùng một đường duy nhất: recorder được truyền vào, hoặc adapter trên hàng đợi RAM.
- `createGatewayGapRecorder` tạo một recorder dùng chung cho chat và MCP (`scripts/start-gateway.mjs`).
- Adapter Supabase chuẩn hóa `domain`, đoán theo câu hỏi khi thiếu, cảnh báo khi không lưu được.
- Test hợp đồng đối chiếu với `schema.sql`, là nguồn sự thật độc lập với code và mock.
