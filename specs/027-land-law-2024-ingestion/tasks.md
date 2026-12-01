# Tasks 027: Lát Cắt Dọc Nạp Luật Đất Đai 2024

- [x] **t1 (Lát 1 - Fetch & Ingestion 31/2024/QH15):** Tải toàn văn 16 Chương Luật Đất đai 2024 và bóc tách thành `data/processed/31_2024_QH15.chunks.json`.
- [x] **t2 (Lát 2 - Safe Upload Supabase):** Cập nhật `upload-chunks-to-supabase.mjs` (`--only-doc`, bảo toàn embeddings cũ) và nạp sạch chunks Luật Đất đai 2024 lên `public.legal_chunks`.
- [x] **t3 (Lát 3 - Mở rộng Agent, Search & UI sang 6 Lĩnh vực / 7 Văn bản):** Cập nhật `LegalDomain`, `DOMAINS_LANDSCAPE_DATA`, `OUT_OF_SCOPE_DOMAINS`, `IntentRouter`, `InputRouter`, `Admin Chat`.
- [x] **t4 (Lát 4 - Tests & Code Review Gate):** Viết `specs/027-land-law-2024-ingestion/tests/land-law.test.ts`, chạy build/tsc/admin build/test/eval và qua Code Review Gate.

