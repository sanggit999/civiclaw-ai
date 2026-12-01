# Plan 027: Kế Hoạch Nạp Luật Đất Đai 2024 (`31/2024/QH15`)

## 1. Dữ liệu & Script Ingestion
- `scripts/fetch-clean-text.mjs`: Bổ sung `31_2024_QH15` (`Luật Đất đai nước Cộng hòa xã hội chủ nghĩa Việt Nam 2024`, `chaptersCount: 16`).
- `scripts/run-all-ingestion.mjs`: Bổ sung metadata `31/2024/QH15` (`domain: 'LAND'`, `effectiveDate: '2024-08-01'`).
- `scripts/upload-chunks-to-supabase.mjs`: Thêm `--only-doc=<docNumber>` và loại bỏ ghi đè `embedding: null` mặc định (chỉ ghi `embedding: null` khi có `--reset-embeddings`), bảo vệ tuyệt đối vector đã backfill.

## 2. Core Types, Agent & Search Domain
- `src/ingestion/types.ts` & `src/agent/types.ts`: Thêm `'LAND'` vào `LegalDomain`; cập nhật `queryRewritePromptTemplate` sang `7 văn bản luật`.
- `src/storage/types.ts`: Cập nhật `DOCUMENT_TITLE_CATALOG['31/2024/QH15']` và mô tả `DEFAULT_DOMAIN_CATALOG.LAND`.
- `src/search/gap-queue.ts`: Thêm từ khóa `LAND` (`đất đai`, `thu hồi đất`, `sổ đỏ`, `giấy chứng nhận quyền sử dụng đất`).
- `src/agent/domain-landscape.ts`: Thêm bản đồ `LAND` (4 pillars, 4 guidedTopics), `landPatterns` + alias `'đất đai'`/`'31/2024/qh15'`, bỏ `Đất đai` khỏi `OUT_OF_SCOPE_DOMAINS`, cập nhật `formatHonestFallback` sang 6 lĩnh vực / 7 văn bản.
- `src/session/intent-router.ts` & `src/session/input-router.ts`: Cập nhật mô tả 6 lĩnh vực gồm Đất đai (`31/2024/QH15`).
- `admin/app/chat/page.tsx` & sidebar badge (nếu cần): Bổ sung lựa chọn & preset Đất đai.

