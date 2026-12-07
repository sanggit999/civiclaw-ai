# Bước 1: Product Review — Bộ nhớ Hồ sơ Người dùng Telegram Theo Từng Cá nhân (Per-User Telegram Memory)

## 1. Vấn đề (Problem Statement)
- **Đối tượng gặp vấn đề:** Công dân sử dụng Telegram Bot (kết nối qua Hermes Agent `v0.23.3` trên WSL2) và Quản trị viên hệ thống CivicLaw AI.
- **Nỗi đau thực tế (Pain Point):**
  1. **Rò rỉ ngữ cảnh chéo giữa các người dùng (Cross-User Leakage):** Bộ nhớ mặc định của Hermes Agent (`MEMORY.md` / `USER.md`) lưu trữ **toàn cục (global)** trên máy chủ WSL2. Khi Công dân A nhắn thông tin cá nhân (loại xe, hợp đồng lao động, nơi cư trú, hoàn cảnh pháp lý) và sau đó Công dân B nhắn tin vào cùng Telegram Bot, Hermes có thể đọc nhầm thông tin của Công dân A để trả lời Công dân B.
  2. **Mất ngữ cảnh phiên MCP khi khởi động lại:** Trong `CivicLawMcpHandler` (`src/mcp/civiclaw-mcp-handler.ts`), `verify_legal_citations` đang mặc định `sessionId = 'hermes-mcp-default'` và lưu ánh xạ `externalSessionMap` trong bộ nhớ RAM (tối đa 500 phiên). Khi Gateway (`:3001`) khởi động lại, ánh xạ phiên bị mất; đồng thời `chat_sessions.user_id` hiện tham chiếu `auth.users(id)` (UUID) nên không thể lưu trực tiếp `telegram_id` của người dùng ngoài.
- **Hậu quả nếu không làm:**
  - Vi phạm nghiêm trọng quyền riêng tư / rò rỉ dữ liệu cá nhân (PII) giữa các công dân trên Telegram.
  - AI tư vấn sai bối cảnh (ví dụ nhầm người đang hỏi là lao động thời vụ với người đang tranh chấp đất đai của người dùng trước).
  - Công dân phải lặp lại bối cảnh cá nhân mỗi lần mở phiên trò chuyện mới.

---

## 2. Hành vi mong muốn (Desired Behavior)
1. **Hồ sơ & Bộ nhớ Dài hạn Theo Từng `telegram_id` trên CivicLaw Backend (Supabase):**
   - Thay thế hoàn toàn việc ghi thông tin khách hàng vào `MEMORY.md` / `USER.md` toàn cục của Hermes bằng bộ nhớ có cấu trúc lưu trong Supabase, định danh chặt chẽ theo `(channel, external_user_id)` (ví dụ: `channel = 'telegram'`, `external_user_id = '<telegram_id>'`).
2. **Mở rộng MCP Server (`POST /mcp`, `0` Gemini LLM calls) với 2 Tool Hồ sơ Người dùng:**
   - `get_user_profile`: Lấy hồ sơ bối cảnh pháp lý dài hạn (`displayName`, `preferredDomain`, `profileFacts`, `memoryNotes`) và thông tin phiên gần nhất của đúng `telegram_id` (tuyệt đối không trả dữ liệu của `telegram_id` khác).
   - `update_user_profile`: Cập nhật / gộp có kiểm soát các thông tin bối cảnh pháp lý của đúng `telegram_id` (có giới hạn độ dài, số lượng fact tối đa và kiểm tra hợp lệ đầu vào).
3. **Liên kết Bền vững với `chat_sessions`:**
   - Mở rộng `verify_legal_citations` nhận thêm tùy chọn `telegramId` / `userId` để gắn `external_user_id` và `external_session_key` vào `chat_sessions`, giúp khôi phục ánh xạ phiên từ Supabase ngay cả sau khi Gateway khởi động lại.
4. **Cập nhật Hermes Skill (`civiclaw-legal-assistant`):**
   - Hướng dẫn Hermes: **CẤM** ghi PII/ngữ cảnh công dân vào `MEMORY.md` / `USER.md`; luôn gọi `get_user_profile(telegramId)` khi bắt đầu luồng tư vấn mới và `update_user_profile(telegramId, ...)` khi công dân cung cấp bối cảnh pháp lý hữu ích cho các lần hỏi sau.

---

## 3. Bản dựng Giao diện / Luồng tương tác (Mock-up)

```text
+-----------------------------------------------------------------------------+
| TELEGRAM MULTI-USER ISOLATION FLOW (HERMES AGENT <-> CIVICLAW MCP :3001)    |
+-----------------------------------------------------------------------------+
| [Công dân A | telegram_id: 1001]                                            |
|   User A: "Tôi đang chạy xe máy ở TP.HCM, mới bị CSGT lập biên bản vượt đèn"|
|   Hermes -> MCP: get_user_profile(telegramId="1001") -> { found: false }    |
|   Hermes -> MCP: search_legal_db(query="vượt đèn đỏ xe máy")                |
|   Hermes -> MCP: update_user_profile(telegramId="1001",                     |
|                    preferredDomain="TRAFFIC",                               |
|                    profileFacts={ vehicle_type: "xe máy", city: "TP.HCM" }) |
|   Hermes -> MCP: verify_legal_citations(..., telegramId="1001",             |
|                    sessionId="tg:1001:main")                                |
|   Bot -> User A: "Với xe máy tại TP.HCM, mức phạt theo Nghị định 168..."    |
+-----------------------------------------------------------------------------+
| [Công dân B | telegram_id: 2002] (Nhắn ngay sau đó vào CÙNG Telegram Bot)   |
|   User B: "Tôi muốn hỏi về hợp đồng thuê nhà trọ"                           |
|   Hermes -> MCP: get_user_profile(telegramId="2002") -> { found: false }    |
|   (KHÔNG thấy "xe máy" hay "TP.HCM" của User A!)                            |
|   Hermes -> MCP: search_legal_db(query="hợp đồng thuê nhà trọ")             |
|   Hermes -> MCP: update_user_profile(telegramId="2002",                     |
|                    preferredDomain="HOUSING",                               |
|                    profileFacts={ role: "người thuê trọ" })                |
|   Bot -> User B: "Về hợp đồng thuê nhà ở theo Luật Nhà ở 2023..."           |
+-----------------------------------------------------------------------------+
```

> [!NOTE]
> **Quy định về dữ liệu Mock-up:**
> Các ID `1001`, `2002` và nội dung hội thoại trên chỉ mang tính minh họa UX. Tuyệt đối không hardcode các ID hoặc chuỗi mẫu này vào mã nguồn production `src/`.

---

## 4. Làm rõ & Giả định (Clarify - Cấm đoán mò)
> [!IMPORTANT]
> Chỉ bắt đầu lập trình khi mọi nghi vấn nghiệp vụ đã được xác nhận.

- [x] **Q1:** Định danh người dùng Telegram dùng khóa nào và có cần gắn với `auth.users` của Supabase Auth không?
  - *Trả lời:* Dùng cặp `(channel, external_user_id)` với `channel` mặc định là `'telegram'` và `external_user_id` là chuỗi `telegram_id` (ví dụ `"1001"` hoặc `"tg_1001"` được chuẩn hóa). Không bắt buộc có bản ghi trong `auth.users` vì công dân Telegram không đăng nhập Supabase Auth.
- [x] **Q2:** Có tạo MCP Server mới hay tái sử dụng `CivicLawMcpHandler` trên `POST /mcp`?
  - *Trả lời:* Tái sử dụng `CivicLawMcpHandler` (`src/mcp/civiclaw-mcp-handler.ts`) hiện có trên Central API Gateway (`POST /mcp`, bảo vệ bởi `x-api-key`), giữ nguyên cam kết `0` Gemini LLM calls.
- [x] **Q3:** Khi `update_user_profile` được gọi nhiều lần cho cùng một `telegram_id`, dữ liệu `profileFacts` và `memoryNotes` cập nhật theo cơ chế nào?
  - *Trả lời:* `profileFacts` gộp nông (shallow merge) theo key mới ghi đè key cũ, giữ lại các key cũ không bị chạm tới; `memoryNotes` nối thêm (append) và tự cắt giữ tối đa `maxNotesPerUser` ghi chú mới nhất (tránh phình vô hạn). Hỗ trợ `clearFacts` / `replaceFacts` khi cần xóa bối cảnh cũ.
- [x] **Q4:** Dữ liệu hồ sơ Telegram có được phép truy cập công khai qua Supabase `anon` key không?
  - *Trả lời:* **Không.** Bảng `user_profiles` bật RLS nghiêm ngặt và chỉ cấp quyền cho `service_role` (truy cập qua CivicLaw Backend sau lớp xác thực `x-api-key`), không tạo policy `USING (true)` cho `anon`.

---

## 5. Tiêu chí Nghiệm thu (Acceptance Criteria / BDD)

### Kịch bản 1: Lưu và truy xuất hồ sơ theo `telegram_id` (Happy Path)
* **Given (Cho trước):** Người dùng Telegram có `telegramId = "884422"` chưa có hồ sơ trong hệ thống, MCP Gateway hoạt động với `x-api-key` hợp lệ.
* **When (Khi):** Hermes gọi `tools/call` `update_user_profile` với `telegramId: "884422"`, `preferredDomain: "LABOR"`, `profileFacts: { employment_type: "hợp đồng xác định thời hạn" }`, `note: "Đang hỏi về trợ cấp thôi việc"`, sau đó gọi `get_user_profile` với `telegramId: "884422"`.
* **Then (Thì):** `get_user_profile` trả về `found: true`, đúng `externalUserId: "884422"`, `preferredDomain: "LABOR"`, `profileFacts.employment_type === "hợp đồng xác định thời hạn"` và `memoryNotes` chứa ghi chú vừa lưu, không phát sinh bất kỳ lệnh gọi `GeminiLlmProvider` nào.

### Kịch bản 2: Cô lập tuyệt đối giữa nhiều người dùng Telegram (Multi-User Isolation)
* **Given (Cho trước):** Đã tồn tại hồ sơ của `telegramId = "1001"` (`vehicle_type: "xe máy"`) và `telegramId = "2002"` (`role: "người thuê trọ"`).
* **When (Khi):** Client gọi `get_user_profile` với `telegramId: "2002"` hoặc gọi `update_user_profile` cho `"2002"`.
* **Then (Thì):** Kết quả trả về chỉ chứa dữ liệu của `"2002"`; không bao giờ trả về hoặc ghi đè bất kỳ trường thông tin nào của `"1001"`.

### Kịch bản 3: Xử lý ngoại lệ, Validation & Giới hạn kích thước (Resilience & Fallback)
* **Given (Cho trước):** Client gửi `get_user_profile` hoặc `update_user_profile` với `telegramId` rỗng, quá dài (`> maxExternalUserIdLength`), chứa ký tự điều khiển không hợp lệ, hoặc `profileFacts` vượt quá giới hạn `maxFactsPerUser`.
* **When (Khi):** `CivicLawMcpHandler` xử lý yêu cầu.
* **Then (Thì):** Trả về JSON-RPC `McpToolCallResult` với `isError: true` và thông điệp lỗi rõ ràng, không ghi dữ liệu rác vào Supabase và không làm sập API Gateway. Nếu Supabase tạm thời lỗi kết nối, trả lỗi có cấu trúc an toàn.

### Kịch bản 4: Bền vững ánh xạ phiên qua DB khi khởi động lại Gateway
* **Given (Cho trước):** Phiên `sessionId: "tg:1001:main"` của `telegramId: "1001"` đã được lưu qua `verify_legal_citations`, sau đó bộ nhớ `externalSessionMap` trên RAM bị xóa (mô phỏng restart Gateway).
* **When (Khi):** Client gọi lại `verify_legal_citations` với `sessionId: "tg:1001:main"`, `telegramId: "1001"` và `query` mới.
* **Then (Thì):** Hệ thống tra cứu lại đúng `chat_sessions.id` theo `(external_user_id, external_session_key)` từ `ISessionStore` / Supabase và nối tiếp tin nhắn vào đúng phiên cũ thay vì tạo phiên trùng lặp.

### Kịch bản 5: Cấu hình Linh hoạt — Không Hardcode (Anti-Hardcode)
* **Given (Cho trước):** `CivicLawMcpHandler` / `UserProfileStore` được khởi tạo với `UserProfileConfig` tùy biến (ví dụ `maxFactsPerUser: 5`, `maxNoteLength: 100`, `defaultChannel: 'telegram'`).
* **When (Khi):** Hệ thống kiểm tra giới hạn cập nhật hồ sơ.
* **Then (Thì):** Hệ thống áp dụng đúng ngưỡng từ `UserProfileConfig` truyền vào thay vì giá trị cố định trong thân hàm.
