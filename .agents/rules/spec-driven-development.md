---
trigger: always_on
---
<!--
================================================================================
⚠️ CẢNH BÁO: FILE NÀY ĐƯỢC TỰ ĐỘNG SINH (AUTO-GENERATED) TỪ .claude/
TUYỆT ĐỐI KHÔNG SỬA TAY FILE NÀY!
Chỉnh sửa bản gốc tại: .claude/rules/spec-driven-development.md
Sau đó chạy: npm run sync (hoặc python3 -I scripts/sync-ai-config.py)
================================================================================
-->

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
