# Việc cần làm: 041

Test chạy từ `D:\civiclaw-ai`; mock chỉ ở `fetch`.

## Lát 1: Gemini lỗi thì dự phòng trả lời

- [x] `src/rag/openai-llm-provider.ts`, `fallback-llm-provider.ts`; test `tests/llm-fallback.test.ts`.
- [x] Test: `Gemini 403 → dự phòng trả lời`; `Gemini ok → không gọi dự phòng`; `body và header đúng`; `baseUrl có / cuối`.
- [x] `npx vitest run specs/041` pass.

## Lát 2: Lỗi và cấu hình

- [x] Test: `cả hai lỗi → ném lỗi không chứa khoá`; `200 rỗng là lỗi`; `quá hạn`; `thiếu biến → trả đúng primary`; `cắt ngoặc dở dang`.
- [x] `.env.example` thêm 4 biến `LLM_FALLBACK_*`.
- [x] `npx vitest run specs/041` pass.

## Lát 3: Nối gateway, chặn nội dung hợp đồng

- [x] `scripts/start-gateway.mjs`: bọc router và synthesis; `setDefaultMaxOutputTokens` vẫn gọi trên provider Gemini.
- [x] `src/session/pipeline.ts`: yêu cầu hợp đồng không qua `condenser`.
- [x] Test: `câu thẩm định hợp đồng có lịch sử không gọi LLM router`; `trích dẫn sai → thiếu căn cứ`; `router JSON bọc ``` vẫn hiểu`.
- [x] `npm test` và `npm run build` pass.

## Lát 4: Chạy thật

- [x] Cần bạn: đặt 3 biến `LLM_FALLBACK_*` vào `.env`. Đã dùng Groq `qwen/qwen3.8-27b`; 31/12 thử qua gateway: câu có dấu, không dấu, nối tiếp đều có trích dẫn.
- [x] Thử câu có dấu, không dấu, câu nối tiếp trên điện thoại. 31/12: người dùng thử trên A04s qua Wi-Fi, xác nhận đúng.
- [x] Review độc lập PASS. 31/12: vòng đầu FAIL (2 Important), đã sửa, kiểm lại PASS.
