# Tasks 045

Lệnh kiểm tra: `npx vitest run specs/045` (chạy từ `D:\`).

- [x] Lát 1: provider Ollama, cấu hình theo env, tra cứu qua hàm RPC mới (tiêu chí 1, 5).
- [x] Lát 2: Ollama lỗi thì tra từ khoá; tạo vector chạy tiếp được, không đụng cột cũ (tiêu chí 2, 6).
- [x] Lát 3a: người dùng chạy `migration.sql`; tạo 8.666 vector; `node scripts/eval-embedding.mjs` đạt (tiêu chí 3, 4).
- [x] Lát 3b: `npm test`, `npm run build` pass; review độc lập PASS.
