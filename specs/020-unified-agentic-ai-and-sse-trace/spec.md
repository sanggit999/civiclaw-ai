# Spec 020: Unified Multi-Tool Agentic AI & Real SSE Trace (Tầng 5)

## 1. Vấn đề (Problem Statement)
1. **Hai Agent bị tách rời (`CivicLawAgent` vs `ContractAuditorAgent`):** Người dân đang trò chuyện trên khung Chat (`/chat`) nếu dán một điều khoản hợp đồng để hỏi *"Điều khoản này có trái luật không?"* thì `CivicLawAgent` chỉ chạy RAG tra cứu chung thay vì kích hoạt `ContractAuditorAgent` để chấm điểm rủi ro (`RED_ILLEGAL` / `YELLOW_WARNING` / `GREEN_SAFE`), trích căn cứ và gợi ý câu đàm phán lại.
2. **Câu hỏi đa ý / so sánh dễ bị sót một vế:** Câu hỏi có 2 vế độc lập hoặc so sánh chéo (vd: *"So sánh mức phạt vượt đèn đỏ xe máy và ô tô"* hoặc *"Nghỉ việc ngang bị mất lương có trái luật không, và công ty giữ sổ BHXH thì xử lý thế nào?"*) hiện chạy duy nhất 1 truy vấn `topK = 5`, dễ bị nghiêng về 1 vế.
3. **SSE Streaming mô phỏng chưa phản ánh suy luận thực tế:** `ChatController.handleChatStream()` mới chỉ gửi 1 phase `CONDENSING` rồi chờ xong toàn bộ mới phát kết quả; `streamChatMessage()` phía Web Admin chưa đọc luồng `text/event-stream` thực từ `/api/gateway/chat/stream`.

---

## 2. Hành vi Mong muốn & Tiêu chí Nghiệm thu (BDD Given-When-Then)

### BDD 1: Hợp nhất Tool `audit_contract_clause` vào `CivicLawAgent`
- **Given:** `CivicLawAgent` đã đăng ký công cụ `audit_contract_clause` kết nối với `ContractAuditorAgent`.
- **When:** Công dân gửi tin nhắn yêu cầu kiểm tra/rà soát một điều khoản hoặc trích đoạn hợp đồng cụ thể trong khung chat (ví dụ: *"Kiểm tra giúp mình điều khoản hợp đồng lao động này: Điều 2: Thời gian thử việc 90 ngày và lương 70%."*).
- **Then:** Agent định tuyến sang `audit_contract_clause` (sử dụng nguyên văn `rawUserQuery` để không mất số liệu), trả về đánh giá rủi ro `RED_ILLEGAL` / `YELLOW_WARNING` / `GREEN_SAFE`, căn cứ điều luật chính thức, gợi ý sửa đổi, và gắn `metadata.agentMode = 'AUDIT_CONTRACT_CLAUSE'`. Các câu hỏi pháp luật tổng quát thông thường (vd: *"Hợp đồng vô hiệu là gì?"*) vẫn đi `search_legal_code` như cũ.

### BDD 2: Bounded Multi-Query Decomposition cho Câu hỏi Đa ý / So sánh
- **Given:** `CivicLawAgent` bật `enableMultiQueryDecomposition = true` với giới hạn trần `maxSubQueries = 2`.
- **When:** Công dân hỏi câu so sánh hoặc 2 vế rõ ràng (vd: *"So sánh mức phạt vượt đèn đỏ xe máy với ô tô"*).
- **Then:** Agent tách thành tối đa `2` truy vấn con cô đọng, chạy `search_legal_code` song song, gộp danh sách `citations` và `verifiedSources` không trùng lặp, tổng hợp câu trả lời đủ cả 2 vế (có fallback ghép phần có căn cứ nếu LLM gặp sự cố), và đặt `metadata.agentMode = 'MULTI_QUERY_SYNTHESIS'`.

### BDD 3: Real Agent Progress Trace qua SSE Streaming
- **Given:** Client gọi `POST /api/v1/chat/stream` (hoặc `streamChatMessage` trên trình duyệt).
- **When:** `ContextualRagPipeline` & `CivicLawAgent` thực thi các bước điều phối (`ROUTING` -> `DECOMPOSING` / `TOOL_CALL` -> `RETRY_REWRITE` -> `SYNTHESIZING`).
- **Then:** Từng sự kiện `event: progress` được đẩy real-time qua `SseStreamWriter` ngay khi Agent bước vào từng chặng, sự kiện `done` kèm `thoughtTrace`, và `streamChatMessage` trên trình duyệt parse chuẩn các SSE events đó (giữ tương thích fallback cho Node unit tests).
