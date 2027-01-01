# IMPOSSIBLE.md: Việc làm hỏng, chưa làm được, đang sai logic

Cập nhật: 01/01/2027, tại commit `023cbf9` (mục D, E). Mục A đến C giữ theo lần cập nhật 30/12/2026. Mục A, B, C ghi theo lần rà ngày 29/12; việc cần làm tiếp ở mục D.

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
- **Tạm thời:** đã ghi cảnh báo vào rule môi trường (spec 034). Spec 048: chạy 0 test thì thoát mã lỗi, không còn báo xanh; nguyên nhân ở ổ đĩa viết thường chưa sửa.

### A2. Cache cũ có thể sống lại sau khi restart gateway
- **Mục tiêu:** đổi cấu hình trên `/configs` thì cache cũ mất hiệu lực (spec 032).
- **Prompt (08/12):** "rồii tiếp tục cần bạn xem business của Cấu hình Hệ thống cho Tôi bảng system_configs", sau đó "lên 032"
- **Tiêu chí trượt:** spec 032, kịch bản 1: "không dùng dữ liệu cũ trước khi đổi cấu hình".
- **Hiện tượng:** `corpusVersion` mới chỉ lưu trong RAM (`src/cache/types.ts`). Restart quay về `v1` hoặc giá trị env, nên bản cache cũ còn hạn TTL được dùng lại. Lần live test 08/12 không thử restart.
- **Kiểm chứng:** Đọc code.

## B. Chưa làm được hoặc chưa xong

| # | Việc | Prompt lúc giao | Tiêu chí chưa đạt | Tình trạng |
|---|---|---|---|---|
| B1 | Backfill 100% embedding | (01/12) "Nạp dần 100% vector còn lại ok chứ nhỉ?" | Mọi chunk có vector để tìm ngữ nghĩa | Spec 024 đã tích `[x]` khi mới có 955/6.568. Ngày 01/12 dashboard ghi 1.905/8.666; 02/12 script báo còn thiếu 6.761 (giới hạn 1.000 request/ngày). **Kiểm tra trực tiếp trên Supabase ngày 29/12: vẫn 1.905/8.666 (22%), còn thiếu 6.761.** |
| B2 | App cho người dùng | (17/11) "Tôi hướng là web là admin còn app là dành cho user" | Chưa có spec | Repo không có mã app. Kênh người dùng hiện là bot Telegram qua Hermes. |
| B3 | Chạy bot 24/7 | (07/12) "giờ Tôi tắt máy là die thì phải có vps để nó sống" | Chưa có spec | Repo không có Dockerfile hay cấu hình deploy. |
| B4 | Agent tự nạp kiến thức từ web vào DB | (02/12) "agent tìm trên mạng web đúng và ở db đang sai sót hoặc thiếu thì hermes có cải thiện hơn và tranding vào db có được không?" | Không áp dụng | **Cố ý không làm** (spec 028, chống nhiễm dữ liệu): chỉ đẩy vào hàng đợi chờ duyệt. |
| B5 | Model dự phòng AgentRouter với tiếng Việt có dấu | (03/12) "nếu user chat tiếng việt có dấu thì […] có cách nào để both được không?" | Trả lời được câu có dấu | Đã né bằng cách dùng Gemini làm model chính. Đường dự phòng AgentRouter từng chặn `content-blocked`; chưa test lại. |

## C. Đã từng hỏng, sau đó đã sửa

Trạng thái "đã sửa" dựa trên commit và log, không test live lại. Riêng C7 đến C10 đã qua test tự động (321/321) và review, chưa chạy với DB thật.

| # | Lỗi | Prompt lúc báo | Tiêu chí đã trượt | Cách sửa |
|---|---|---|---|---|
| C1 | Hỏi mức phạt vượt đèn đỏ thì báo chưa có dữ liệu | (23/11) "hiện tại Tôi chat Vượt đèn đỏ xe máy bị xử phạt bao nhiêu […] thì trả lời THÔNG BÁO VỀ CĂN CỨ PHÁP LÝ…" | Câu hỏi trong phạm vi dữ liệu phải có câu trả lời kèm trích dẫn | `d9ac581`, spec 012 |
| C2 | Câu hỏi nối tiếp (lượt 2) bị báo chưa có dữ liệu | (27/11) "hiện tại đang chưa hoạt động Tôi gửi lượt 2 thì boá THÔNG BÁO VỀ CĂN CỨ PHÁP LÝ…" | Hội thoại nhiều lượt giữ được ngữ cảnh | Spec 016 (bỏ regex, dùng LLM) |
| C3 | Hardcode từ đồng nghĩa, stop words, regex | (20/11) "cho Tôi hỏi sao nhiều fix cứng hardcode thế?" | Chính sách Anti-Hardcode | `4cceed4`, spec 014, spec 016 |
| C4 | Lỗi hydration và lỗi `map` trên web admin | (20/11) "Cannot read properties of undefined (reading 'map') at LawsBrowserPage" | Trang admin chạy không lỗi | `20f0070`, `1e7e882` |
| C5 | Bot Telegram trả lời bằng kiến thức chung, không lấy từ DB | (02/12) "hì hiện tại chưa lấy từ db của chúng ta" | Spec 028, BDD 5 | Skill và MCP trong Hermes, test lại 03/12 |
| C6 | Câu trả lời streaming bị cắt cụt | (08/12) "push đi rồi lên spec fix lưu ý 2" | Nội dung hiển thị khớp `result.answer` | Spec 031 (`f4d6948`) |
| C7 | Hàng đợi khoảng trống tri thức: MCP báo tên bảng không tồn tại, báo đã lưu khi ghi lỗi; câu hỏi từ chat chỉ nằm trong RAM | (29/12) "Cần xem lại logic của bảng knowledge_gaps để làm" | Spec 028 BDD 4; câu hỏi thiếu căn cứ phải tới `/gaps` | Spec 033 (đã merge) |
| C8 | `/code-review` nhận diff rỗng trên `main` | (19/11) "khi xong spec thì sẽ mặc định sử dụng /requesting-code-review và ở claud là /code-review" | Reviewer phải xem được thay đổi của spec | Spec 034: diff so với working tree |
| C9 | Claude Code không nhận subagent `code-reviewer` | (15/11) "CẤU HÌNH 1 LẦN - XÀI CẢ 3 CON AI" | Agent trong bản gốc phải dùng được | Spec 034: thêm frontmatter |
| C10 | Tài liệu AI cũ, lặp; Codex thiếu rules | (16/11) "Bạn xem rồi làm cho Tôi, .claude là master" | Cả 3 công cụ đọc cùng một bộ quy tắc | Spec 034: sinh `AGENTS.md` từ bản gốc |

## D. Việc còn lại để ổn logic (làm trước Flutter)

Làm lần lượt, mỗi mục một spec. "Kiểm chứng" theo quy ước đầu file.

| # | Việc | Loại | Kiểm chứng |
|---|---|---|---|
| D1 | ~~Xác thực của web admin chưa đủ chặt~~ Đã sửa ở spec 040 | Bảo mật | Test và review |
| D2 | ~~Web admin còn trả thông báo lỗi gốc~~ Đã sửa ở spec 040 | Bảo mật | Test và review |
| D3 | ~~`/api/v1/search` nhận `mode: "admin"` từ người gọi và bỏ qua ngưỡng; tra cứu qua `/mcp` không áp ngưỡng~~ Đã sửa ở spec 044 | Chốt căn cứ | Đọc code (reviewer 038) |
| D4 | ~~Tra cứu không ra kết quả chỉ ghi vào RAM, không tới `/gaps`~~ Đã sửa ở spec 042 | Mất dữ liệu | Đọc code |
| D9 | ~~Đoạn hợp đồng dán vào ô tra cứu vẫn có thể được gửi tới dịch vụ embedding: bộ tra cứu lai chạy trước khi nhận diện hợp đồng~~ Sửa một phần ở spec 043: đoạn dán không có dấu hiệu nhận diện vẫn đi ra ngoài | Riêng tư | Đọc code (reviewer 042), chưa chạy thử |
| D10 | ~~Tra cứu qua `/mcp` không ghi câu hỏi nhưng vẫn trả thông báo "đã ghi nhận"~~ Đã sửa ở spec 043 | Thông báo sai | Đọc code (reviewer 042) |
| D5 | Cache cũ sống lại sau khi restart (mục A2); cache MCP trả kết quả mà không kiểm lại ngưỡng (reviewer 044) | Dữ liệu cũ | Đọc code |
| D6 | Chưa kiểm nội dung câu trả lời so với nguồn; chỉ kiểm trích dẫn | Chất lượng, việc lớn | Đọc code |
| D7 | ~~Test báo xanh khi chạy từ `d:\` (mục A1)~~ Đã sửa ở spec 048: 0 test là lỗi. Vẫn phải chạy từ `D:\` | Chốt chặn | Test |
| D8 | ~~Embedding mới 22% (mục B1), phụ thuộc quota~~ Đã sửa ở spec 045: bge-m3 chạy local, đủ 8.666/8.666 ở cột `embedding_local` | Dữ liệu | Test, review, đo trên DB thật |
    
Việc nhỏ, gộp khi tiện:

- Web admin: đăng nhập đã giới hạn 5 lần / 15 phút (spec 052). Còn lại: bộ đếm trong RAM; bơm email rác liên tục thì chặn được người đăng nhập; chưa rõ giới hạn của Supabase Auth khi gọi thẳng. (Dữ liệu giả khi DB lỗi hoặc rỗng và câu trả lời viết cứng sai mức phạt đã gỡ ở spec 048.)
- `/mcp` còn trả lỗi gốc (hồ sơ người dùng, body sai).
- `/sessions`: hai số "Tổng" đã đúng (spec 050). Còn lại: chỉ xem được 30 phiên gần nhất, chưa có phân trang; trình đọc màn hình có thể bỏ qua ký tự "—" khi chưa có số liệu (reviewer 050).
- `/health` đã phản ánh DB (spec 051). Còn lại: Dashboard chờ cả số liệu (hạn 15s) mới hiện trạng thái, nên DB treo thì thẻ ghi "Đang kiểm tra" lâu; Ollama tắt và số chunk đo lúc khởi động chưa được phản ánh (reviewer 051).
- Dashboard: bấm "Làm mới" trùng nhịp tự làm mới thì kết quả cũ có thể đè kết quả mới (reviewer 049).
- Spec 048 (mức Minor): phản hồi kiểm toán 200 sai dạng hiện thành "AN TOÀN" điểm 0; "Thử lại" ở `/contracts` tạo hồ sơ mới khi lần lỗi là "phiên bản mới"; `/laws` lỗi vẫn kèm dòng "Không tìm thấy điều khoản"; `fetchContractVersions` nuốt lỗi; Dashboard thiếu số liệu vẫn tô xu hướng tích cực; `/configs` rỗng hiện form mặc định kèm thông báo.
- Spec 045 (mức Minor): cache không phân biệt nhà cung cấp embedding; `run-eval.mjs` bỏ qua `EMBEDDING_PROVIDER`; Ollama treo thì mỗi câu chờ 30 giây; lỗi khi đếm vector bị nuốt.
- Chat không đọc cache câu trả lời (reviewer 038, chưa tự kiểm).
- Tên lĩnh vực ngoài phạm vi: từ khoá thắng phân loại, có thể gán nhầm; danh sách nhãn lặp ở prompt và code.

**Chưa nghiệm thu thật:** spec 036 đến 040 mới qua test và review, chưa chạy gateway với Gemini và DB thật.

## E. Đã thử nhưng không đưa vào (01/01/2027)

Mục tiêu chung: giảm số câu đúng bị báo "chưa đủ căn cứ" ở `/api/v1/search`. Người dùng chọn giữ logic đang có (ngưỡng tương đồng 0,72, không reranker). Code của hai thử nghiệm đã bỏ.

| # | Thử nghiệm | Kết quả | Vì sao không đưa vào |
|---|---|---|---|
| E1 | Reranker `bge-reranker-v2-m3` chạy bằng `llama-server` (spec 046) | Trả lời được tăng từ 7/30 lên 17/30, lọt ngoài phạm vi 0/20 | Review FAIL: quá thời gian chờ khi nhiều request hoặc câu dài, server có lúc hỏng tới khi khởi động lại, kết quả lỗi bị cache. Đã sửa nhưng chưa review lại. Thêm một tiến trình phải chạy. Ngưỡng và tiêu chí được chọn sau khi xem số đo |
| E2 | Hạ ngưỡng tương đồng xuống 0,68 (spec 047) | Trả lời được tăng từ 26/81 lên 44/81 | Review FAIL: trả sai căn cứ. "Mức trợ cấp thất nghiệp được tính thế nào?" (độ tương đồng 0,707) nhận điều về trợ cấp mất việc và thôi việc |

Rút ra:
- Ngưỡng 0,72 chỉ cách câu ngoài kho ở E2 khoảng 0,013. Không nên hạ.
- Đoạn "Đo" của spec 045 nên đọc kèm ghi chú: "Mức phạt khi vứt rác ra đường" không hẳn ngoài phạm vi, vì Nghị định 168/2024 Điều 17 phạt người điều khiển ô tô đổ rác ra đường.
- Còn chưa đo: chat (có LLM viết lại câu hỏi) trả đúng bao nhiêu phần trăm câu hỏi đời thường. Mới thử 2 câu về vượt đèn đỏ, đều đúng.

## Phạm vi của tài liệu

Chưa bao phủ: các yêu cầu giao qua Codex (không tìm thấy log) và các lỗi UI/UX mang tính cảm nhận. Không phải mọi spec đều đã được đối chiếu từng tiêu chí với code.
