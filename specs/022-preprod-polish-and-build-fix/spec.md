# Spec 022: Dọn Nợ Kỹ Thuật Trước Production (Pre-Production Polish & Admin Build Fix)

## 1. Vấn đề (Problem Statement)
Sau khi hoàn thành liên tiếp Specs 018–021 (nạp thêm Bộ luật Dân sự 2015 nâng tổng kho dữ liệu lên **6.568 chunks / 6 văn bản luật thuộc 5 lĩnh vực**, hiển thị ReAct `thoughtTrace`, chuẩn hóa Admin Telemetry), hệ thống còn hai điểm nợ kỹ thuật cần dọn sạch trước khi đóng gói Production hoặc mở rộng giai đoạn mới:
1. **Lỗi TypeScript cản trở Production Build ở Admin (`admin/app/laws/page.tsx`):** Hai thẻ `<Banner>` dùng sai props cũ (`variant`, `message`) trong khi `@astryxdesign/core` yêu cầu `status` (`"warning" | "error" | "success" | "info"`) và `description`, làm `npx tsc -p admin/tsconfig.json --noEmit` và `npm --prefix admin run build` thất bại.
2. **Thông điệp / Log / Nhãn UI lỗi thời (`"5 bộ luật"`, `"5 văn bản"`, `"4.715 chunks"`):** Nhiều log khởi động, prompt mô tả và nhãn giao diện Admin vẫn ghi `"4.715 chunks"` hoặc `"5 bộ luật/5 văn bản"` thay vì phản ánh đúng thực trạng **6 văn bản luật thuộc 5 lĩnh vực pháp luật (6.568 chunks)** — dễ gây hiểu nhầm cho quản trị viên và người dùng cuối.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **Given** quản trị viên hoặc CI chạy kiểm tra type & production build cho Admin (`npx tsc -p admin/tsconfig.json --noEmit` và `npm --prefix admin run build`),
  **When** quá trình biên dịch chạy qua `admin/app/laws/page.tsx`,
  **Then** không có bất kỳ lỗi TypeScript hay build nào; cả 2 `<Banner>` truyền đúng `status` (`"warning"` / `"error"`), `title`, và `description`.
- **Given** hệ thống khởi động Gateway, chạy RAG/Agent và hiển thị các màn hình Admin (`layout`, `chat`, `contracts`, `gaps`, `sessions`),
  **When** đọc thông báo khởi tạo, `SEARCH_MESSAGES.NOT_FOUND_FALLBACK`, `queryRewritePromptTemplate` và tiêu đề UI,
  **Then** các nhãn thông tin công khai đồng bộ **5 lĩnh vực / 6 văn bản luật** (không còn log cứng `"4.715 chunks"` hay mô tả sai `"5 văn bản luật"` khi thực tế đã có 6 văn bản), đồng thời **bảo toàn** các hợp đồng chuỗi kiểm thử hiện hữu (`"nằm ngoài phạm vi 5 bộ luật trên"` trong `domain-landscape.ts` và offline fallback `4715` trong `admin/lib/api-client.ts` phục vụ bộ test Spec 009 & Spec 012).

## 3. Ranh giới An toàn (Non-Negotiable Boundaries)
- Không chạy `npm --prefix admin run build` song song khi `next dev` đang giữ khóa `admin/.next/`.
- Không làm gãy bất kỳ assertion nào của Spec 009 (`4715` mock fallback trong `admin/lib/api-client.ts`) hoặc Spec 012 (`'5 lĩnh vực pháp luật cốt lõi'`, `'nằm ngoài phạm vi 5 bộ luật trên'`).
- Xóa mọi file tạm sinh ra trong quá trình kiểm tra (như `admin/tsconfig.tsbuildinfo`) trước khi commit.
