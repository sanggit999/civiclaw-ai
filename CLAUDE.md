# CivicLaw AI

Trợ lý AI pháp luật Việt Nam: chỉ trả lời khi có căn cứ, trích dẫn nguồn kiểm chứng được. Thiếu căn cứ thì đưa câu hỏi vào hàng đợi `unresolved_queries` cho Admin.

- **Stack:** TypeScript strict, Node `node:http` gateway `:3001`, Next.js `admin/` (Astryx) `:3000`, Supabase pgvector, Gemini, Upstash Redis, MCP `POST /mcp`.
- **Dữ liệu:** 7 văn bản, 6 lĩnh vực (`TRAFFIC`, `LABOR`, `SOCIAL_INSURANCE`, `HOUSING`, `LAND`, `CIVIL`).
- **Mã nguồn:** `src/`. Đặc tả và test: `specs/NNN-<tên>/`. Schema: `specs/*/*.sql`.

## Lệnh

- `npm test` · `npm run build` · `npm run sync` · `npx --prefix admin tsc --noEmit`

## Cấu hình AI

- Bản gốc: `CLAUDE.md` và `.claude/`. Sửa ở đây rồi chạy `npm run sync`.
- Tự sinh, không sửa tay: `AGENTS.md`, `.agents/`, `.codex/agents/`.

## Quy tắc (bắt buộc)

Chi tiết trong `.claude/rules/`: SDD, Ponytail và chống hardcode, phong cách trả lời, bẫy môi trường.
