---
trigger: always_on
---
<!--
================================================================================
⚠️ CẢNH BÁO: FILE NÀY ĐƯỢC TỰ ĐỘNG SINH (AUTO-GENERATED) TỪ .claude/
TUYỆT ĐỐI KHÔNG SỬA TAY FILE NÀY!
Chỉnh sửa bản gốc tại: .claude/rules/ai-environment-gotchas.md
Sau đó chạy: npm run sync (hoặc python3 -I scripts/sync-ai-config.py)
================================================================================
-->

# Bẫy môi trường

- Chạy test từ đường dẫn có ổ đĩa viết hoa (`D:\...`). Từ `d:\...` vitest báo pass nhưng chạy 0 test; "no tests" nghĩa là chưa kiểm gì.
- Luôn mở IDE/terminal tại thư mục gốc, nếu không sẽ mất `AGENTS.md`, `.agents/`, `.codex/`.
- Codex chỉ nạp `.codex/` khi dự án được trust trong `~/.codex/config.toml` (`[projects."<đường dẫn dự án>"]`, `trust = true`).
- Skills của Codex và Antigravity nằm ở `.agents/skills/`, không phải `.codex/skills/`. Không tạo lại thư mục `.agent/` (số ít).
