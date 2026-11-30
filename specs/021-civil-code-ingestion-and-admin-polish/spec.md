# Spec 021: Nạp Bộ luật Dân sự 2015 (`91/2015/QH13`), `thoughtTrace` UI & Hoàn thiện Số liệu Thật Admin

## 1. Vấn đề (Problem Statement)
1. **Thiếu nguồn chunks gốc của Bộ luật Dân sự 2015 (`91/2015/QH13`):** Hiện `data/raw/` và `data/processed/` mới chứa 5 văn bản của 4 lĩnh vực (4.715 chunks). Mảng `CIVIL` mới chỉ rà soát hợp đồng vay qua rule tĩnh, chưa có dữ liệu điều khoản gốc để RAG trả lời trực tiếp các câu hỏi dân sự (giao dịch vô hiệu, lãi suất vay, xử lý tài sản bảo đảm).
2. **UI Admin chưa khai thác hết telemetry thật từ Spec 019 & 020:**
   - `/chat` đã nhận `thoughtTrace` trong SSE `done` nhưng chưa hiển thị khung xem lại chuỗi suy luận ReAct.
   - Dashboard `/` vẫn còn chữ tĩnh minh họa ở thẻ *Khoảng Trống Tri Thức* (`"Đã xử lý 3/5 câu hỏi ghi nhận (Tỷ lệ: 60%)"`) và *Phiên Tư Vấn* (`"+12% tuần này"`), đồng thời thiếu icon `/favicon.ico` gây 404 console trên trình duyệt.
3. **Golden Eval Dataset chưa có bài kiểm tra cho mảng Dân sự 2015:** Sau khi nạp `91/2015/QH13`, cần bổ sung các ca tra cứu Dân sự vào `DEFAULT_GOLDEN_RETRIEVAL_CASES` để khóa hồi quy chất lượng.

---

## 2. Hành vi Mong muốn & Tiêu chí Nghiệm thu (BDD Given-When-Then)

### BDD 1: Tải, Bóc tách & Đồng bộ Bộ luật Dân sự 2015 (`91/2015/QH13`)
- **Given:** Script tải văn bản chính thức (`scripts/fetch-clean-text.mjs`), parser (`scripts/run-all-ingestion.mjs`), và uploader (`scripts/upload-chunks-to-supabase.mjs`).
- **When:** Chạy quy trình tải & ingestion cho `91/2015/QH13` (`domain: 'CIVIL'`).
- **Then:** Sinh thành công `data/raw/91_2015_QH13.txt` và `data/processed/91_2015_QH13.chunks.json` đầy đủ các điều luật trọng tâm (`Điều 117`, `Điều 123`, `Điều 299`, `Điều 468`), `normalizeDomain('CIVIL') === 'CIVIL'`, đồng bộ được lên bảng `public.legal_chunks`, và `LegalSearchEngine` truy xuất chính xác câu hỏi về Dân sự 2015.

### BDD 2: Hiển thị `thoughtTrace`, Số liệu Thật Dashboard & Chặn 404 `/favicon.ico`
- **Given:** Web Admin (`/`, `/chat`) đang hiển thị số liệu hệ thống và lịch sử chat SSE.
- **When:**
  1. Bot hoàn tất phản hồi trên `/chat` kèm `thoughtTrace`.
  2. Dashboard `/` nhận `AdminSystemStats` từ `/api/stats`.
  3. Trình duyệt yêu cầu `/favicon.ico`.
- **Then:**
  1. `/chat` hiển thị mục đóng/mở gọn gàng `<details>` chứa danh sách các bước `thoughtTrace` thực tế của Agent.
  2. Dashboard tính toán và hiển thị đúng tổng số gap đã xử lý / tổng số gap thực tế từ `stats`, không còn chữ tĩnh `"3/5 (60%)"` hay `"+12% tuần này"`.
  3. Route `/favicon.ico` và `admin/app/icon.svg` trả HTTP `200`, loại bỏ 404 console trên Chrome.

### BDD 3: Golden Eval Dataset Bao Phủ Đủ 5 Lĩnh Vực (gồm Dân sự 2015)
- **Given:** Bộ `DEFAULT_GOLDEN_RETRIEVAL_CASES` trong `src/eval/golden-dataset.ts`.
- **When:** Chạy `npm run eval`.
- **Then:** Toàn bộ các ca truy xuất (bao gồm Giao thông, Lao động, BHXH, Nhà ở, **Dân sự 2015** và Out-of-Scope) + Contract Audit đều đạt ngưỡng `passedThresholds === true`.
