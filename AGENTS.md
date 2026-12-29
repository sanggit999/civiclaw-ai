<!--
================================================================================
⚠️ CẢNH BÁO: FILE NÀY ĐƯỢC TỰ ĐỘNG SINH (AUTO-GENERATED) TỪ .claude/
TUYỆT ĐỐI KHÔNG SỬA TAY FILE NÀY!
Chỉnh sửa bản gốc tại: CLAUDE.md và .claude/rules/
Sau đó chạy: npm run sync (hoặc python3 -I scripts/sync-ai-config.py)
================================================================================
-->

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

---

# Bẫy môi trường

- Chạy test từ đường dẫn có ổ đĩa viết hoa (`D:\...`). Từ `d:\...` vitest báo pass nhưng chạy 0 test; "no tests" nghĩa là chưa kiểm gì.
- Luôn mở IDE/terminal tại thư mục gốc, nếu không sẽ mất `AGENTS.md`, `.agents/`, `.codex/`.
- Codex chỉ nạp `.codex/` khi dự án được trust trong `~/.codex/config.toml` (`[projects."<đường dẫn dự án>"]`, `trust = true`).
- Skills của Codex và Antigravity nằm ở `.agents/skills/`, không phải `.codex/skills/`. Không tạo lại thư mục `.agent/` (số ít).

---

# Phong cách trả lời: Explanatory, ngắn gọn

- Nói bản chất và lý do trước, giải pháp sau; chia bước khi việc phức tạp.
- Nêu đánh đổi, rủi ro và bẫy thường gặp có liên quan.
- Code có chú thích chi tiết: hàm, biến và các khối quan trọng.

---

# Ponytail và chống hardcode

Trước khi viết code, dừng ở bậc đầu tiên đáp ứng được:
1. YAGNI: chưa cần thì không làm.
2. Dùng lại helper, type, pattern có sẵn trong repo.
3. Thư viện chuẩn TypeScript/Node.js.
4. Tính năng gốc của HTML/CSS, OS, ràng buộc DB.
5. Chỉ dùng dependency đã có trong `package.json`, không cài thêm.
6. Viết được một dòng rõ nghĩa thì viết một dòng.
7. Chỉ viết đủ code để pass test theo spec.

- Sửa bug ở nguyên nhân gốc (hàm dùng chung), không vá từng nơi gọi.
- Không bao giờ cắt: validation tại trust boundary, xử lý lỗi và chống mất dữ liệu, bảo mật, accessibility.

## Hardcode

- **Cấm trong code production (`src/`, `admin/`):** secret, token, mật khẩu (dùng `.env`); URL, host, port (env hoặc config); số và chuỗi ma thuật (hằng có tên hoặc Options); đường dẫn tuyệt đối máy cá nhân; dữ liệu pháp lý sống như mức phạt, điều luật (lấy từ DB).
- **Cho phép:** dữ liệu minh hoạ trong mock-up của `spec.md`, fixture và mock trong `tests/` hoặc `mocks/`, prototype UI tĩnh khi backend chưa có, giá trị mặc định là hằng có tên.
- Mock tạm phải có `// TODO(mock)` và được thay bằng kết nối thật ở lát cắt cuối.

---

# SDD: spec -> plan -> tasks -> tests & code -> review

Áp dụng cho mọi tính năng hoặc logic mới, trong `specs/NNN-<tên>/`.

| File | Nội dung bắt buộc |
|---|---|
| `spec.md` | Vấn đề, hành vi mong muốn, Given-When-Then, mock-up, điểm cần làm rõ (không đoán) |
| `plan.md` | Hợp đồng component, data model, ràng buộc và fallback, types/signatures (kèm `ConfigOptions`, `DefaultConfig`), call graph Mermaid |
| `tasks.md` | Lát cắt dọc (Input -> Logic -> Output), mỗi lát có lệnh kiểm tra. Cấm chia theo tầng ngang |
| `tests/*.test.ts` | Viết trước code |

- Lát 1: happy path. Lát 2: ngoại lệ, fallback, kiểm chứng không hardcode. Lát 3: khử trùng lặp, nối môi trường thật, gỡ hết mock ở tầng dữ liệu.
- Tích `[x]` khi: đã review, `npm test` pass, không hardcode secret/endpoint/số ma thuật, mock chỉ nằm trong `tests/` hoặc `mocks/`.
- **Đóng spec và merge** chỉ khi review **độc lập** PASS; sửa hết Critical/Important trước khi merge hoặc sang spec tiếp theo.
- Lệnh review: Claude Code và Antigravity `/code-review` (Antigravity có thể dùng `/requesting-code-review`); Codex `/review` hoặc `@code-reviewer`.
- Không sửa spec để hợp thức hoá code sai.
- Tên bảng, cột, `status`, endpoint phải tra từ `schema.sql` hoặc code đang chạy; tên mới thì ghi "tạo mới" kèm migration.
- Test so với nguồn độc lập (schema), mock chỉ ở biên ngoài, ghi thất bại thì không báo thành công.
