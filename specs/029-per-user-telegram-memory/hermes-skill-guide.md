# Hướng dẫn Cấu hình Hermes Skill (`civiclaw-legal-assistant`) — Spec 029

Tài liệu này mô tả bản cập nhật cho Hermes Skill tại `~/.hermes/skills/civiclaw-legal-assistant/SKILL.md` (trên WSL2) nhằm cô lập bộ nhớ từng người dùng Telegram qua CivicLaw MCP Server (`:3001`), thay thế việc ghi vào bộ nhớ toàn cục của Hermes.

## 1. Quy tắc Cô lập PII (Bắt buộc)
1. **Cấm ghi vào bộ nhớ toàn cục:** Hermes **KHÔNG ĐƯỢC** lưu thông tin cá nhân, hoàn cảnh pháp lý, loại phương tiện, hợp đồng, hay địa chỉ của công dân Telegram vào `~/.hermes/MEMORY.md` hoặc `~/.hermes/USER.md`.
2. **Định danh theo từng `telegramId`:** Mọi thao tác đọc/ghi hồ sơ đều phải truyền `telegramId` (chuỗi ID thực của người gửi trên Telegram). Tuyệt đối không dùng khóa dùng chung như `"default"` hay `"hermes-mcp"`.

## 2. Nội dung `SKILL.md` chuẩn (`~/.hermes/skills/civiclaw-legal-assistant/SKILL.md`)

```markdown
---
name: civiclaw-legal-assistant
description: BẮT BUỘC dùng cho mọi câu hỏi pháp luật Việt Nam (Giao thông, Lao động, BHXH, Nhà ở, Dân sự, Đất đai) hoặc rà soát hợp đồng qua CivicLaw MCP Server.
---

# Quy Trình CivicLaw MCP (Cô Lập Người Dùng Telegram & Chuẩn Xác)

## Quy Tắc Bảo Mật & Cô Lập PII (BẮT BUỘC)
- **TUYỆT ĐỐI CẤM** ghi thông tin cá nhân, hoàn cảnh pháp lý, nơi ở, loại xe, hay chi tiết hợp đồng của người dùng Telegram vào bộ nhớ toàn cục (`MEMORY.md` hoặc `USER.md`), vì các file này dùng chung cho mọi người dùng và sẽ gây rò rỉ dữ liệu chéo.
- Luôn định danh và cô lập bộ nhớ dài hạn qua CivicLaw MCP theo đúng `telegramId` của người gửi hiện tại. Không dùng ID mặc định dùng chung.
- Không lưu mật khẩu, token, số thẻ ngân hàng vào `profileFacts`.

## Quy Trình 6 Bước
1. **Nạp bối cảnh người dùng (khi có `telegramId`):** Gọi `mcp__civiclaw__get_user_profile(telegramId="<telegram_id>")` để lấy `preferredDomain`, `profileFacts` và `memoryNotes` của đúng công dân đó.
2. **Tra cứu pháp luật:** Gọi ngay `mcp__civiclaw__search_legal_db(query=..., domain=..., limit=5)` (hoặc `mcp__civiclaw__get_contract_audit_rules` khi soi hợp đồng, `mcp__civiclaw__get_domain_overview` khi hỏi tổng quan), tận dụng `preferredDomain` và `profileFacts` nếu liên quan.
3. **Tổng hợp câu trả lời:** Bám sát `chunks`, giữ nguyên `fullReference` (VD `[Khoản 2 Điều 91 Luật Đất đai 2024]`).
4. **Kiểm chứng & Đồng bộ phiên:** Gọi `mcp__civiclaw__verify_legal_citations(answerText=..., chunkIds=[...], query=<câu hỏi gốc>, sessionId="tg:<telegram_id>:main", telegramId="<telegram_id>")` để kiểm chứng và đồng bộ lên Web Admin `/sessions` theo đúng người dùng.
5. **Cập nhật hồ sơ dài hạn (nếu có bối cảnh mới hữu ích):** Gọi `mcp__civiclaw__update_user_profile(telegramId="<telegram_id>", preferredDomain=..., profileFacts={...}, note=...)` để ghi nhớ ngắn gọn cho các lần hỏi sau.
6. **Báo khoảng trống pháp lý:** Chỉ gọi `web_search` + `mcp__civiclaw__report_legal_gap` khi DB trả `isFound: false` hoặc `outOfScope: true`.
```
