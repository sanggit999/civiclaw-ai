# Spec 025: Nâng Cấp Tầng 4–5 Chuyên Sâu — Agentic Contract Version Diff

## 1. Vấn đề (Problem Statement)
Hệ thống đã sở hữu `VersionDiffEngine` (Spec 007) và lưu được lịch sử các phiên bản hợp đồng (`v1, v2, ...`) trong `IContractVersionStore`, nhưng năng lực so sánh biến thiên phiên bản vẫn đang bị ẩn:
1. Chưa có endpoint API Gateway cho phép chủ động so sánh 2 phiên bản bất kỳ (`GET /api/v1/contracts/compare`).
2. `CivicLawAgent` chưa có công cụ `compare_contract_versions` trong vòng lặp ReAct để công dân/quản trị viên hỏi trực tiếp bằng ngôn ngữ tự nhiên trong Chat (ví dụ: *"So sánh hợp đồng `<id>` bản 1 với bản 2 đã sửa được lỗi gì chưa?"*).
3. Trang `/contracts` trên Web Admin mới chỉ liệt kê danh sách phiên bản (`v1`, `v2`), chưa có nút và bảng trực quan hiển thị **Rủi ro đã khắc phục (`resolvedViolations`)**, **Rủi ro mới phát sinh (`newViolations`)** và **biến thiên điểm an toàn (`scoreDelta`)**.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **Given** hồ sơ hợp đồng `documentId` có từ 2 phiên bản trở lên trong `IContractVersionStore`,
  **When** client gọi `GET /api/v1/contracts/compare?documentId=<id>&v1=1&v2=2` (hoặc bỏ trống `v1/v2` để tự động so sánh 2 bản gần nhất),
  **Then** trả HTTP `200` với `previousVersion`, `currentVersion` và đối tượng `comparison` (`scoreDelta`, `status`, `resolvedViolations`, `newViolations`, `summary`). Thiếu `documentId` hoặc `v1/v2` không hợp lệ trả HTTP `400`; không tìm thấy hồ sơ/phiên bản trả HTTP `404`.
- **Given** người dùng gửi tin nhắn yêu cầu so sánh phiên bản hợp đồng kèm `documentId` vào `CivicLawAgent`,
  **When** `decideAction()` phát hiện ý định so sánh phiên bản hợp đồng,
  **Then** Agent kích hoạt công cụ `compare_contract_versions`, tổng hợp câu trả lời rõ ràng gồm điểm biến thiên, danh sách rủi ro đã xử lý / mới phát sinh kèm trích dẫn điều luật liên quan.
- **Given** quản trị viên trên trang `/contracts` đã thẩm định từ 2 phiên bản trở lên của cùng 1 hồ sơ hợp đồng,
  **When** chọn 2 phiên bản (mặc định `v[n-1]` vs `v[n]`) và nhấn **"So Sánh Phiên Bản (Diff)"**,
  **Then** giao diện gọi Gateway qua `compareContractVersions()` và hiển thị thẻ kết quả trực quan (`IMPROVED` / `REGRESSED` / `UNCHANGED`, `scoreDelta`, rủi ro đã gỡ và rủi ro mới).
