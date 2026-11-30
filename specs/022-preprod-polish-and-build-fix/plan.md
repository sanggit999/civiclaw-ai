# Plan 022: Kiến Trúc & Kế Hoạch Chỉnh Sửa Tối Giản (Ponytail)

## 1. Kiến trúc & Hợp đồng Thành phần
- **Tầng UI Admin (`admin/app/laws/page.tsx`):**
  - Hợp đồng `@astryxdesign/core`: `BannerProps` bắt buộc `{ status: "warning" | "error" | "success" | "info", title: ReactNode, description?: ReactNode }`.
  - Thay `variant="warning"` -> `status="warning"`, `variant="error"` -> `status="error"`, và `message=...` -> `description=...`.
- **Tầng Đồng bộ Copy & Telemetry (`src/`, `scripts/`, `admin/app/`):**
  - Chuẩn hóa cụm từ mô tả phạm vi kho luật sang **6 văn bản luật** (thuộc **5 lĩnh vực pháp luật**: Giao thông đường bộ NĐ 168/2024 & Luật 36/2024, Lao động 2019, BHXH 2024, Nhà ở 2023, Dân sự 2015).
  - `scripts/start-gateway.mjs`: Bỏ con số hardcode `"4.715 chunks"`, dùng log động/khái quát khi nạp kho dữ liệu từ Supabase hoặc in số thực tế sau khi load.
  - `src/search/engine.ts` (`SEARCH_MESSAGES.NOT_FOUND_FALLBACK`): Đổi `"5 bộ luật hiện hành"` -> `"6 văn bản luật hiện hành"`.
  - `src/agent/types.ts` (`queryRewritePromptTemplate`): Đổi `"5 văn bản luật (...)"` -> `"6 văn bản luật (...)"`.
  - **Bảo toàn Backward-Compatibility cho Tests:**
    - Giữ nguyên chuỗi `'nằm ngoài phạm vi 5 bộ luật trên'` trong `src/agent/domain-landscape.ts` (được kiểm tra bởi Spec 012 `agent-integration.test.ts:209`).
    - Giữ nguyên offline mock `4715` trong `admin/lib/api-client.ts` (được kiểm tra bởi Spec 009 `admin-api.test.ts`).

## 2. Rủi ro & Cách phòng tránh
- **Rủi ro ghi đè `.next`:** Tắt daemon `next dev` (`:3000`) trước khi chạy `npm --prefix admin run build`.
- **Rủi ro timeout test mạng:** Tắt Gateway (`:3001`) trước khi chạy `npm test` để Spec 009 chạy nhánh offline siêu tốc.
