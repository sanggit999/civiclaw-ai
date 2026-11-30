# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 021

- [x] **Lát 1 (Tải, Bóc tách & Đồng bộ Bộ luật Dân sự 2015 `91/2015/QH13`):**
  - Cập nhật `scripts/fetch-clean-text.mjs`, `scripts/run-all-ingestion.mjs`, `scripts/upload-chunks-to-supabase.mjs`, `src/storage/types.ts`, và `specs/003-supabase-storage/tests/upload-batch.test.ts`.
  - Chạy `node scripts/fetch-clean-text.mjs`, `npm run build && npm run ingest`, verify chunks `91_2015_QH13.chunks.json`, và chạy `npm run upload:supabase`.
  - *Kiểm tra:* `npx vitest run specs/003-supabase-storage/tests/upload-batch.test.ts specs/002-hybrid-search-fallback/tests/search-real-data.test.ts`

- [x] **Lát 2 (Admin UI Polish: `thoughtTrace`, Dynamic Dashboard Stats, & `favicon.ico`):**
  - Thêm `admin/app/icon.svg` + `admin/app/favicon.ico/route.ts`.
  - Cập nhật `admin/lib/api-client.ts`, `admin/app/chat/page.tsx` (hiển thị `<details>` `thoughtTrace`), và `admin/app/page.tsx` (tính động tỷ lệ xử lý Gap & loại bỏ nhãn giả).
  - *Kiểm tra:* `npx --prefix admin tsc --noEmit`

- [x] **Lát 3 (Mở rộng Golden Eval cho BLDS 2015, Full Tests, Review Gate & Live Chrome E2E):**
  - Cập nhật `src/eval/golden-dataset.ts` thêm các ca BLDS 2015 và viết test kiểm chứng tại `specs/021-civil-code-ingestion-and-admin-polish/tests/civil-and-polish.test.ts`.
  - Chạy `npm run build`, `npx --prefix admin tsc --noEmit`, full `npm test`, `npm run eval`, Code Review Gate độc lập, Live Chrome kiểm tra `/`, `/laws`, `/chat`, rồi commit & push `origin/main`.
