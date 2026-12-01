# Spec 027: Mở Rộng Lĩnh Vực Thứ 6 — Luật Đất Đai 2024 (31/2024/QH15)

## 1. Vấn đề (Problem Statement)
Trong lộ trình Hướng B, hệ thống đã có sẵn 6 văn bản luật thuộc 5 lĩnh vực (`TRAFFIC`, `LABOR`, `SOCIAL_INSURANCE`, `HOUSING`, `CIVIL`) và cột/danh mục `LAND` đã chuẩn bị sẵn trong `public.legal_domains` trên Supabase, nhưng **Luật Đất đai 2024 (`31/2024/QH15`)** vẫn chưa được nạp. Mọi câu hỏi về sổ đỏ, thu hồi đất, bồi thường, chuyển mục đích sử dụng đất đều bị `OUT_OF_SCOPE_DOMAINS` chặn lại thay vì tra cứu điều khoản thật.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **Given** chạy `scripts/fetch-clean-text.mjs` và `scripts/run-all-ingestion.mjs`,
  **When** bóc tách toàn văn 16 Chương của Luật Đất đai 2024 (`31/2024/QH15`),
  **Then** sinh `data/raw/31_2024_QH15.txt` và `data/processed/31_2024_QH15.chunks.json` với `domain = 'LAND'`, `docNumber = '31/2024/QH15'`, đầy đủ `article` / `clause` / `point` / `fullReference`.
- **Given** nạp `31_2024_QH15.chunks.json` lên Supabase qua `upload-chunks-to-supabase.mjs --only-doc=31/2024/QH15`,
  **When** hoàn tất upsert lên `public.legal_chunks`,
  **Then** toàn bộ chunks mới được lưu với `domain = 'LAND'`, đồng thời **không xóa hay ghi đè** các `embedding VECTOR(768)` đang có sẵn trên Supabase.
- **Given** người dùng hỏi tổng quan `"Quy định về Luật Đất đai 2024"` hoặc hỏi cụ thể (ví dụ `"Điều kiện cấp Giấy chứng nhận quyền sử dụng đất"` / `"bồi thường khi Nhà nước thu hồi đất"`),
  **When** đi qua `CivicLawAgent` và `LegalSearchEngine`,
  **Then** Agent không còn chặn thành `OUT_OF_SCOPE`; trả lời đúng `domain_landscape` (`LAND`) hoặc `search_legal_code` trích dẫn chuẩn xác `31/2024/QH15`. Đồng thời cập nhật thông điệp phạm vi hệ thống lên **6 lĩnh vực / 7 văn bản luật**.

