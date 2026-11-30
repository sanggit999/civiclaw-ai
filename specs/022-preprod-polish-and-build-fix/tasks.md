# Tasks 022: Lát Cắt Dọc Nghiệm Thu Trước Production

- [x] **t1 (Lát 1 - Admin Build Fix):** Sửa props `<Banner>` tại `admin/app/laws/page.tsx` (`status` + `description`), đảm bảo `npx tsc -p admin/tsconfig.json --noEmit` và `npm --prefix admin run build` pass 0 lỗi.
- [x] **t2 (Lát 2 - Copy & Log Sync):** Đồng bộ thông điệp/log/nhãn UI từ `4.715 chunks` / `5 văn bản` / `5 bộ luật` sang `6 văn bản luật` / `5 lĩnh vực` trong `scripts/`, `src/` và `admin/app/` mà không phá vỡ Spec 009 & Spec 012.
- [x] **t3 (Lát 3 - Verification Tests & Gates):** Viết `specs/022-preprod-polish-and-build-fix/tests/preprod-polish.test.ts`, chạy đầy đủ `npm run build`, `npx tsc -p admin/tsconfig.json --noEmit`, `npm --prefix admin run build`, `npm test`, `npm run eval`, xóa `admin/tsconfig.tsbuildinfo`, hoàn thành Code Review Gate và đẩy lên `origin/main`.
