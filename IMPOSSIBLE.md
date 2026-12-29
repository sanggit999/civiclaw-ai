# IMPOSSIBLE.md: Việc làm hỏng, chưa làm được, đang sai logic

Cập nhật: 29/12/2026, tại commit `aa7f605`.

- **Prompt** được trích nguyên văn (giữ cả lỗi gõ) từ lịch sử Antigravity trên máy dev, ngày ghi theo giờ UTC.
- Mục ghi "không có prompt riêng" là lỗi phát hiện khi rà soát, không phải do một yêu cầu cụ thể.
- Cột "Kiểm chứng": **Đã chạy** = đã tái hiện; **Đọc code** = suy ra từ code, chưa chạy; **Lịch sử** = theo log, commit cũ.

## A. Đang sai ở thời điểm cập nhật

### A1. Test báo xanh dù không chạy test nào
- **Mục tiêu:** `npm test` là chốt chặn trước khi đóng spec.
- **Prompt:** không có prompt riêng.
- **Tiêu chí trượt:** CLAUDE.md §2: chỉ đóng spec khi `npm test` đã XANH; Definition of Done: test pass 100%.
- **Hiện tượng:** chạy từ `d:\civiclaw-ai` (ổ đĩa viết thường) ra "2 passed, no tests". Chạy từ `D:\` ra 307/307 test pass.
- **Kiểm chứng:** Đã chạy (`npx vitest run specs/001`).

### A2. `/code-review` nhận diff rỗng
- **Mục tiêu:** review độc lập sau mỗi spec.
- **Prompt (19/11):** "Tôi cần Bạn cần thêm vào là khi xong spec thì sẽ mặc định sử dụng /requesting-code-review và ở claud là /code-review? […] Tôi muốn code Tôi sẽ ổn định và không bị dính bảo mật"
- **Tiêu chí trượt:** Code Review Gate: reviewer phải xem được thay đổi của spec.
- **Hiện tượng:** `git merge-base origin/main HEAD` trùng HEAD khi ở `main` đã push; thay đổi chưa commit cũng không được tính.
- **Kiểm chứng:** Đã chạy lệnh `merge-base`; chưa chạy cả `/code-review`.

### A3. Claude Code không nhận subagent `code-reviewer`
- **Mục tiêu:** một bản gốc `.claude/`, dùng được cho cả 3 công cụ.
- **Prompt (15/11):** "giờ Tôi muốn setup CẤU HÌNH 1 LẦN - XÀI CẢ 3 CON AI, KHỎI LÀM LẠI TỪ ĐẦU! […]"
- **Tiêu chí trượt:** agent định nghĩa trong bản gốc phải dùng được trên Claude Code.
- **Hiện tượng:** `.claude/agents/code-reviewer.md` thiếu frontmatter `name`/`description`.
- **Kiểm chứng:** Đã chạy (không có trong danh sách agent của phiên Claude Code).

### A4. Cache cũ có thể sống lại sau khi restart gateway
- **Mục tiêu:** đổi cấu hình trên `/configs` thì cache cũ mất hiệu lực (spec 032).
- **Prompt (08/12):** "rồii tiếp tục cần bạn xem business của Cấu hình Hệ thống cho Tôi bảng system_configs", sau đó "lên 032"
- **Tiêu chí trượt:** spec 032, kịch bản 1: "không dùng dữ liệu cũ trước khi đổi cấu hình".
- **Hiện tượng:** `corpusVersion` mới chỉ lưu trong RAM (`src/cache/types.ts`). Restart quay về `v1` hoặc giá trị env, nên bản cache cũ còn hạn TTL được dùng lại. Lần live test 08/12 không thử restart.
- **Kiểm chứng:** Đọc code.

### A5. Tài liệu dự án đã cũ
- **Mục tiêu:** phiên AI mới đọc `CLAUDE.md`/`AGENTS.md` là hiểu đúng dự án.
- **Prompt (16/11):** "Bạn xem rồi làm cho Tôi, .claude là master"
- **Tiêu chí trượt:** không có BDD; tài liệu lệch thực tế.
- **Hiện tượng:** còn ghi "5 bộ luật", Giai đoạn 2 là spec 006, và thư mục `tmp/` không còn tồn tại.
- **Kiểm chứng:** Đã đối chiếu với repo.

## B. Chưa làm được hoặc chưa xong

| # | Việc | Prompt lúc giao | Tiêu chí chưa đạt | Tình trạng |
|---|---|---|---|---|
| B1 | Backfill 100% embedding | (01/12) "Nạp dần 100% vector còn lại ok chứ nhỉ?" | Mọi chunk có vector để tìm ngữ nghĩa | Spec 024 đã tích `[x]` khi mới có 955/6.568. Ngày 01/12 dashboard ghi 1.905/8.666; 02/12 script báo còn thiếu 6.761 (giới hạn 1.000 request/ngày). **Kiểm tra trực tiếp trên Supabase ngày 29/12: vẫn 1.905/8.666 (22%), còn thiếu 6.761.** |
| B2 | App cho người dùng | (17/11) "Tôi hướng là web là admin còn app là dành cho user" | Chưa có spec | Repo không có mã app. Kênh người dùng hiện là bot Telegram qua Hermes. |
| B3 | Chạy bot 24/7 | (07/12) "giờ Tôi tắt máy là die thì phải có vps để nó sống" | Chưa có spec | Repo không có Dockerfile hay cấu hình deploy. |
| B4 | Agent tự nạp kiến thức từ web vào DB | (02/12) "agent tìm trên mạng web đúng và ở db đang sai sót hoặc thiếu thì hermes có cải thiện hơn và tranding vào db có được không?" | Không áp dụng | **Cố ý không làm** (spec 028, chống nhiễm dữ liệu): chỉ đẩy vào hàng đợi chờ duyệt. |
| B5 | Model dự phòng AgentRouter với tiếng Việt có dấu | (03/12) "nếu user chat tiếng việt có dấu thì […] có cách nào để both được không?" | Trả lời được câu có dấu | Đã né bằng cách dùng Gemini làm model chính. Đường dự phòng AgentRouter từng chặn `content-blocked`; chưa test lại. |

## C. Đã từng hỏng, sau đó đã sửa

Trạng thái "đã sửa" dựa trên commit và log, không test live lại. Riêng C7 đã qua test tự động (316/316) và review, chưa chạy với DB thật.

| # | Lỗi | Prompt lúc báo | Tiêu chí đã trượt | Cách sửa |
|---|---|---|---|---|
| C1 | Hỏi mức phạt vượt đèn đỏ thì báo chưa có dữ liệu | (23/11) "hiện tại Tôi chat Vượt đèn đỏ xe máy bị xử phạt bao nhiêu […] thì trả lời THÔNG BÁO VỀ CĂN CỨ PHÁP LÝ…" | Câu hỏi trong phạm vi dữ liệu phải có câu trả lời kèm trích dẫn | `d9ac581`, spec 012 |
| C2 | Câu hỏi nối tiếp (lượt 2) bị báo chưa có dữ liệu | (27/11) "hiện tại đang chưa hoạt động Tôi gửi lượt 2 thì boá THÔNG BÁO VỀ CĂN CỨ PHÁP LÝ…" | Hội thoại nhiều lượt giữ được ngữ cảnh | Spec 016 (bỏ regex, dùng LLM) |
| C3 | Hardcode từ đồng nghĩa, stop words, regex | (20/11) "cho Tôi hỏi sao nhiều fix cứng hardcode thế?" | Chính sách Anti-Hardcode | `4cceed4`, spec 014, spec 016 |
| C4 | Lỗi hydration và lỗi `map` trên web admin | (20/11) "Cannot read properties of undefined (reading 'map') at LawsBrowserPage" | Trang admin chạy không lỗi | `20f0070`, `1e7e882` |
| C5 | Bot Telegram trả lời bằng kiến thức chung, không lấy từ DB | (02/12) "hì hiện tại chưa lấy từ db của chúng ta" | Spec 028, BDD 5 | Skill và MCP trong Hermes, test lại 03/12 |
| C6 | Câu trả lời streaming bị cắt cụt | (08/12) "push đi rồi lên spec fix lưu ý 2" | Nội dung hiển thị khớp `result.answer` | Spec 031 (`f4d6948`) |
| C7 | Hàng đợi khoảng trống tri thức: MCP báo tên bảng không tồn tại, báo đã lưu khi ghi lỗi; câu hỏi từ chat chỉ nằm trong RAM | (29/12) "Cần xem lại logic của bảng knowledge_gaps để làm" | Spec 028 BDD 4; câu hỏi thiếu căn cứ phải tới `/gaps` | Spec 033, nhánh `fix/gap-queue-contract` (chưa merge) |

## Phạm vi của tài liệu

Chưa bao phủ: các yêu cầu giao qua Codex (không tìm thấy log) và các lỗi UI/UX mang tính cảm nhận. Không phải mọi spec đều đã được đối chiếu từng tiêu chí với code.
