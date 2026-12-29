# Spec 034: Ngữ cảnh AI gọn và đủ cho Claude, Gemini, Codex

## Vấn đề
`AGENTS.md` viết tay nên lệch bản gốc: Codex không đọc `.agents/rules/`, thiếu quy tắc. Quy tắc lại bị chép 2-3 lần.

## Tiêu chí nghiệm thu
- **Given** `.claude/rules/*.md`, **When** chạy `npm run sync`, **Then** `AGENTS.md` chứa nguyên văn `CLAUDE.md` và mọi rule.
- **Given** file tự nạp, **Then** `CLAUDE.md` + rules không quá 8.000 ký tự; `AGENTS.md` dưới 32 KiB (ngưỡng mặc định của Codex).
- **Given** `.claude/agents/*.md`, **Then** có frontmatter `name`, `description`.

## Kế hoạch
Hai script sync thêm bước sinh `AGENTS.md`. Không đổi các bước cũ.
