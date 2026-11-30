# Kế hoạch Kiến trúc & Thiết kế Chi tiết — Spec 021

## Bước 2: Kiến trúc & Phạm vi Thay đổi

1. **Ingestion Bộ luật Dân sự 2015 (`91/2015/QH13`):**
   - `scripts/fetch-clean-text.mjs`: Hỗ trợ thêm cấu hình `sectionPrefix` / `sectionsCount` (`Phần 1` .. `Phần 6` ngoài `Chương_I..XX`) để tải sạch toàn văn `Bộ luật Dân sự nước Cộng hòa xã hội chủ nghĩa Việt Nam 2015` từ `vi.wikisource.org` về `data/raw/91_2015_QH13.txt`.
   - `scripts/run-all-ingestion.mjs`: Thêm metadata `91/2015/QH13` (`domain: 'CIVIL'`, `effectiveDate: '2017-01-01'`).
   - `src/storage/types.ts`: Bổ sung `'91/2015/QH13': 'Bộ luật Dân sự 2015'` vào `DOCUMENT_TITLE_CATALOG`.
   - `scripts/upload-chunks-to-supabase.mjs`: Thêm `'CIVIL'` vào whitelist `normalizeDomain`.
   - `specs/003-supabase-storage/tests/upload-batch.test.ts`: Cập nhật assertion tương thích mở rộng kho dữ liệu (`chunks.length >= 4715`, hỗ trợ `'CIVIL'` trong `validDomains`, và đối soát công thức `Math.ceil(chunks.length / 500)`).

2. **Admin UI Polish (Ponytail Native & Real Telemetry):**
   - `admin/app/icon.svg` & `admin/app/favicon.ico/route.ts`: Phục vụ SVG icon tối giản mã `200`, xóa lỗi `404 /favicon.ico`.
   - `admin/lib/api-client.ts` & `admin/app/chat/page.tsx`: Thêm `thoughtTrace?: string[]` vào `ChatPlaygroundMessage`, lưu từ `resultData.thoughtTrace` khi stream xong và render bằng HTML `<details>`/`<summary>` native (Ponytail Rung 4).
   - `admin/app/page.tsx`: Tính động số liệu đã xử lý (`resolvedGaps = totalGaps - pendingGaps`, phần trăm thật) và hiển thị nhãn trạng thái thực từ `stats` / `health` thay cho chuỗi tĩnh `"3/5 (60%)"` hay `"+12% tuần này"`; hiển thị số văn bản/chunks linh hoạt.

3. **Golden Eval Coverage (`src/eval/golden-dataset.ts`):**
   - Thêm các ca retrieval Dân sự 2015 (`91/2015/QH13`: lãi suất vay `Điều 468`, giao dịch dân sự vô hiệu `Điều 123` / `Điều 117`, xử lý tài sản bảo đảm `Điều 299`) sau khi xác minh chunk thực tế sinh ra.
