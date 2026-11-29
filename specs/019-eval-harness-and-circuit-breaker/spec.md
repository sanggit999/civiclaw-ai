# Spec 019: Eval Harness & Runtime LLM Circuit Breaker (Tầng 6 - Harness Engineering)

## 1. Vấn đề (Problem Statement)
1. **Thiếu thước đo chất lượng định lượng (Golden Eval Harness):** Hiện tại `npm test` mới kiểm tra tính đúng đắn logic qua mock fixtures (`238` tests), chưa có công cụ đánh giá định lượng toàn pipeline trên kho 4.715 chunks thực tế và bộ điều khoản hợp đồng chuẩn mỗi khi thay đổi trọng số `/configs`, query rewriter, hoặc system prompt.
2. **Bẫy chờ Timeout khi LLM quá tải (`503`/`429`):** Kiểm thử thực tế cho thấy khi Gemini Free Tier gặp bão `503` hoặc nghẽn timeout (`>8s–20s`), mọi request tiếp theo vẫn tiếp tục gọi API và đợi fail trước khi fallback sang Extractive Mode, làm kéo dài độ trễ cho người dùng.
3. **Thông tin Model trên `/api/v1/health` bị lệch thực tế:** [health-controller.ts](file:///d:/civiclaw-ai/src/api/controllers/health-controller.ts) hiện trả cứng `'gemini-2.5-flash'` trong khi Gateway thực tế chạy `process.env.GEMINI_MODEL` / `gemini-3.5-flash-lite` / `gemini-3.8-flash`.

---

## 2. Hành vi Mong muốn & Tiêu chí Nghiệm thu (BDD Given-When-Then)

### BDD 1: Golden Eval Harness Offline & Live (Throttle an toàn Free Tier)
- **Given:** Một bộ Golden Dataset gồm các truy vấn tìm kiếm pháp luật (tiếng Việt có dấu, không dấu, câu ngoài phạm vi) và bộ điều khoản hợp đồng mẫu (`labor`, `rental`, `civil_loan`).
- **When:** Chạy `EvalRunner.run()` ở chế độ **Offline** (`npm run eval`).
- **Then:** Hệ thống không gọi LLM ngoài (`0` Gemini calls), tính và trả về báo cáo định lượng gồm `retrieval.recallAtK`, `retrieval.mrr`, `retrieval.outOfScopePassRate`, `contractAudit.precision`, `contractAudit.recall`, và đạt toàn bộ ngưỡng tối thiểu cấu hình sẵn. Khi bật chế độ Live (`includeLiveRag: true`, `npm run eval:live`), runner có cơ chế `throttleMs` giãn cách giữa các câu để không đánh sập RPM của Free Tier và đo thêm `groundedRate`, `degradedRate`.

### BDD 2: Runtime LLM Circuit Breaker bảo vệ khỏi bão `429` / `503` / Timeout
- **Given:** `GeminiLlmProvider` cấu hình `circuitFailureThreshold = 2` và `circuitCooldownMs = 30000`.
- **When:** Provider gặp 2 lần lỗi liên tiếp dạng quá tải/mạng (`429`, `503`, `Timeout`).
- **Then:** Circuit Breaker chuyển trạng thái sang `OPEN`; lần gọi thứ 3 trong cửa sổ cooldown **fail-fast ngay lập tức** (không gửi HTTP request, thời gian phản hồi `< 10ms`) để `GroundedRagPipeline` chuyển tức thời sang **Extractive Grounded Fallback**. Khi hết cooldown, trạng thái chuyển `HALF_OPEN`: nếu 1 request thăm dò thành công -> quay về `CLOSED`; nếu tiếp tục lỗi -> mở lại `OPEN`.

### BDD 3: Đồng bộ `/api/v1/health` với Model & Circuit State thực tế
- **Given:** Gateway khởi tạo `GeminiLlmProvider` với model từ `process.env.GEMINI_MODEL` (hoặc fallback mặc định).
- **When:** Client gọi `GET /api/v1/health`.
- **Then:** Trường `llm.model` trả về đúng tên model thực tế (không hardcode `'gemini-2.5-flash'`), kèm `llm.fallbackModel` và `llm.circuitState` (`CLOSED` | `OPEN` | `HALF_OPEN`).
