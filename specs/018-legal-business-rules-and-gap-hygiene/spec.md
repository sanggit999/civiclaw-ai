# Bước 1: Product Review — Hoàn Thiện Quy Tắc Pháp Lý Hợp Đồng & Chống Rác Knowledge Gaps (`018-legal-business-rules-and-gap-hygiene`)

## 1. Vấn đề (Problem Statement)
Qua rà soát toàn diện 17 specs và các tình huống thực tế của công dân:
1. **Contract Auditor (`Spec 006`) còn thiếu các bẫy hợp đồng phổ biến ngay trên 3 hợp đồng mẫu chuẩn:**
   - **HĐ Lao động (`DEFAULT_LABOR_POLICY`):** Chưa bắt điều khoản *quỵt/không thanh toán lương đã làm khi nghỉ việc* (`Khoản 1 Điều 94 & Điều 48 BLLĐ 2019`) và điều khoản *trốn/miễn trách nhiệm đóng BHXH bắt buộc* (`Khoản 1 Điều 168 BLLĐ 2019 & Luật BHXH 2024`).
   - **HĐ Thuê nhà (`DEFAULT_RENTAL_POLICY`):** Chưa bắt điều khoản *chủ nhà đơn phương chấm dứt/yêu cầu người thuê dọn đi gấp dưới 30 ngày* (`Khoản 4 Điều 172 Luật Nhà ở 2023`).
   - **HĐ Vay dân sự (`DEFAULT_LOAN_POLICY`):** `prohibitions` đang rỗng `[]`, chưa bắt điều khoản *tự ý tịch thu/xiết tài sản thế chấp bỏ qua thủ tục đấu giá hoặc Tòa án* (`Điều 299 & Điều 301 BLDS 2015`).
   - **Lệch cấu hình DB cũ:** `SupabaseContractPolicyProvider` trả nguyên object cũ từ DB nên có thể làm mất các rule mới vừa bổ sung ở mặc định.
2. **Knowledge Gap Queue bị ô nhiễm bởi Vòng 1 ReAct (`Spec 002 / 012 / 015`):**
   - Khi công dân gõ văn nói đời thường, Vòng 1 của `CivicLawAgent` tìm dưới ngưỡng -> ghi ngay câu hỏi vào `unresolved_queries`, mặc dù ngay sau đó Vòng 2 (Hermes Query Rewrite Retry) **đã trả lời đúng `isGrounded: true`**! Điều này tạo "gap giả" trên `/gaps`.
3. **Trang Quản trị `/gaps` (`Spec 002 / 009`):**
   - Chưa có ô tìm kiếm cục bộ (hỗ trợ có dấu & không dấu) và `PATCH /api/gaps` chưa validate enum `status` hoặc hỗ trợ `id` dạng UUID.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **BDD 1 (Contract Rules Có dấu & Không dấu):**
  - *HĐLĐ:* Bắt `RED_ILLEGAL` với bẫy *"nghỉ việc không được thanh toán lương"* (`Điều 94`/`Điều 48 BLLĐ 2019`) và *"không đóng BHXH bắt buộc"* (`Điều 168 BLLĐ 2019`, không báo nhầm với HĐ *"đóng đầy đủ BHXH"*).
  - *HĐ Thuê nhà:* Bắt `YELLOW_WARNING` khi chủ nhà yêu cầu *"đơn phương chấm dứt ... dọn đi trong 03 ngày"* (`< 30 ngày`, `Khoản 4 Điều 172 Luật Nhà ở 2023`), không báo nhầm khi báo trước `>= 30 ngày`.
  - *HĐ Vay:* Bắt `RED_ILLEGAL` khi bên cho vay tự ý *"tịch thu tài sản thế chấp không qua tòa án/đấu giá"* (`Điều 299`/`Điều 301 BLDS 2015`).
  - *DB Policy Merge:* `SupabaseContractPolicyProvider` tự merge các rule mặc định mới còn thiếu vào policy nạp từ DB.
- **BDD 2 (Knowledge Gap Hygiene):**
  - Khi Vòng 1 `CivicLawAgent` miss nhưng Vòng 2 Query Rewrite Retry tìm trúng (`isGrounded: true`), **0** bản ghi được ghi vào `GapRecorder`. Chỉ ghi `GapRecorder` khi kết quả cuối cùng sau retry vẫn không đạt ngưỡng tin cậy.
- **BDD 3 (`/gaps` Search & Trust-Boundary Validation):**
  - `PATCH /api/gaps` từ chối `status` không hợp lệ (`400`), hỗ trợ `id` số và UUID. UI `/gaps` lọc nhanh được cả có dấu và không dấu.
