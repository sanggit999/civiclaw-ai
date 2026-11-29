# Bước 1: Product Review — Đồng bộ Admin Contracts, Configs & Sessions (`017-admin-contracts-configs-sessions-sync`)

## 1. Vấn đề (Problem Statement)
Kết quả kiểm thử E2E bằng Chrome DevTools MCP phát hiện 3 điểm lệch giữa Web Admin (`admin/`) và Gateway Backend (`src/`):
1. **`/contracts` (Spec 006 / 007 / 009 — Nghiêm trọng):**
   - Frontend `auditContractDirect()` gửi `{ contractText, contractType }` trong khi Gateway `ContractController.handleAudit()` yêu cầu `{ content, category }`, gây lỗi `400 Bad Request`.
   - Khi bị lỗi 400, `auditContractDirect()` rơi im lặng về dữ liệu giả lập `RENTAL` cứng (ngay cả khi test hợp đồng `LABOR`), và không unwrap cấu trúc `data.version.auditReport` hay hiển thị lịch sử phiên bản `/contracts/versions`.
   - `ContractAuditorAgent` chưa hỗ trợ tiếng Việt không dấu (vd: `"Thoi gian thu viec la 90 ngay va luong 70% muc luong"`) và thiếu luật định lượng mức lương thử việc tối thiểu 85% (Điều 26 BLLĐ 2019).
2. **`/configs` (Spec 009 / 014 — Trung bình):**
   - `GET /api/configs` trả về `search_weights` (5 trọng số Spec 014), `min_query_length`, `confidence_threshold`, `stop_words` (27 từ), nhưng UI `/configs` vẫn hiển thị 2 ô cũ (`Vector Weight 0.70`, `FTS Text Weight 0.30`), thiếu `min_query_length` và hardcode 14 chip `stop_words`.
3. **`/sessions` (Spec 005 / 009 — Nhẹ):**
   - `SupabaseSessionStore` lưu trích dẫn theo schema `GroundedCitation` (`fullReference`, `docNumber`, `article`, `clause`, `point`), còn UI `/sessions` chỉ đọc `documentNumber`/`articleNumber` nên luôn hiện nhãn chung `"Văn bản luật"`, và chưa hiển thị `standaloneQuery` trong chi tiết hội thoại.

## 2. Hành vi mong muốn & Tiêu chí BDD
### Kịch bản 1: Kiểm toán Hợp đồng thật (`/contracts`) & Hỗ trợ Không dấu
- **Given:** Người dùng mở `/contracts`, chọn mẫu Lao động có dấu hoặc nhập đoạn không dấu (`"Thoi gian thu viec la 90 ngay va luong 70% muc luong"`).
- **When:** Bấm `Chạy Kiểm Toán Pháp Lý`.
- **Then:** Frontend gửi đúng payload tới `POST /api/gateway/contracts/audit` (HTTP 200), unwrap `data.version.auditReport`, hiển thị đúng số điều khoản rủi ro (vượt 60 ngày theo Điều 25 & lương < 85% theo Điều 26 BLLĐ 2019), `missingClauses`, badge phiên bản + cho phép xem lịch sử `/contracts/versions`; nếu server trả HTTP 4xx/5xx thì hiển thị Banner lỗi rõ ràng chứ KHÔNG fallback về dữ liệu giả.

### Kịch bản 2: Đồng bộ Cấu hình Động (`/configs`)
- **Given:** DB `system_configs` có `search_weights` (5 trường), `confidence_threshold`, `min_query_length`, `stop_words` (27 từ).
- **When:** Mở `/configs` và lưu chỉnh sửa.
- **Then:** UI hiển thị chính xác toàn bộ 4 cấu hình từ DB (không hardcode 14 từ), cho phép thêm/xóa stop word, lưu qua `PUT /api/configs` (`upsert`) và báo rõ trạng thái hot-reload Gateway.

### Kịch bản 3: Hiển thị chi tiết Phiên kiểm toán (`/sessions`)
- **Given:** Tin nhắn trong Supabase có `citations` (`fullReference`, `docNumber`...) và `standalone_query`.
- **When:** Chọn phiên trên `/sessions`.
- **Then:** Thẻ `CĂN CỨ PHÁP LÝ ĐỐI SOÁT` hiển thị đích danh tên Điều/Khoản/Số hiệu (`fullReference`) và hiển thị `standaloneQuery` của lượt hỏi người dùng.
