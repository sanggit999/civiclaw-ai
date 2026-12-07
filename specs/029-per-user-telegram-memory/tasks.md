# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Per-User Telegram Memory

> **Nguyên tắc phân rã công việc:**
> - Tuyệt đối không chia theo tầng ngang (viết hết DB -> viết hết API -> viết hết MCP).
> - Chia theo **Lát cắt dọc (Vertical Slices)**: Mỗi lát cắt hoàn thành trọn vẹn từ Input -> Logic -> Output và **bắt buộc có lệnh kiểm tra độc lập**.
> - **Chỉ đánh dấu `[x]` sau khi lệnh kiểm tra của lát cắt đó chạy XANH (Test Passed).**

---

### Lát cắt 1: Luồng cốt lõi tối thiểu (Core Happy Path Slice — MCP Profile Tools)
*Mục tiêu: Cho phép `CivicLawMcpHandler` (`tools/list` và `tools/call`) nhận `get_user_profile` và `update_user_profile` theo `telegramId`, chạy end-to-end offline qua `InMemoryUserProfileStore` với `0` Gemini LLM calls.*
- [x] `t1.1: Mở rộng types trong src/session/types.ts (UserProfile, IUserProfileStore, UserProfileConfig, DEFAULT_USER_PROFILE_CONFIG) và src/mcp/types.ts (CivicLawMcpDependencies.userProfileStore)`
- [x] `t1.2: Viết Unit Test Happy Path trong specs/029-per-user-telegram-memory/tests/per-user-telegram-memory.test.ts (Test ĐỎ: tools/list có 7 tools, update_user_profile rồi get_user_profile trả đúng dữ liệu theo telegramId, 0 LLM calls)`
- [x] `t1.3: Cài đặt InMemoryUserProfileStore (src/session/in-memory-user-profile-store.ts) và đăng ký get_user_profile / update_user_profile trong CivicLawMcpHandler (Ponytail tối giản) để test XANH`
*👉 Lệnh kiểm tra Lát 1:* `npm test -- specs/029-per-user-telegram-memory/tests/per-user-telegram-memory.test.ts -t "Happy Path"`

---

### Lát cắt 2: Cô lập Đa người dùng, Ranh giới Sự cố & Anti-Hardcode (Resilience & Isolation Slice)
*Mục tiêu: Bảo đảm tuyệt đối không rò rỉ dữ liệu chéo giữa các `telegramId`, chặn đầu vào không hợp lệ/vượt giới hạn cấu hình, và chứng minh toàn bộ ngưỡng tuân thủ `UserProfileConfig`.*
- [x] `t2.1: Viết Unit Test cô lập đa người dùng (telegramId "1001" vs "2002"), test validation (telegramId rỗng, ký tự điều khiển, vượt maxFactsPerUser / maxNoteLength) và test fallback khi store ném lỗi (Test ĐỎ)`
- [x] `t2.2: Cài đặt normalizeExternalUserId, sanitizeProfileFacts/Notes theo UserProfileConfig và Error Boundary trong CivicLawMcpHandler để test XANH`
- [x] `t2.3: Viết Unit Test kiểm chứng cấu hình tùy biến UserProfileConfig (không hardcode số ma thuật)`
*👉 Lệnh kiểm tra Lát 2:* `npm test -- specs/029-per-user-telegram-memory/tests/per-user-telegram-memory.test.ts -t "Isolation|Resilience|Config"`

---

### Lát cắt 3: Lưu trữ Supabase, Bền vững Phiên & Tích hợp Hermes Skill (Integration Slice)
*Mục tiêu: Tạo migration SQL chuẩn `supabase-postgres-best-practices` (`user_profiles` + `chat_sessions.external_user_id`), cài đặt `SupabaseUserProfileStore`, nối `persistVerifiedTurn` bền vững qua restart, và cập nhật Hermes Skill.*
- [x] `t3.1: Tạo specs/029-per-user-telegram-memory/schema.sql (idempotent DDL, partial indexes, RLS chỉ cho service_role)`
- [x] `t3.2: Viết Integration Test (mock Supabase client cô lập trong tests/) cho SupabaseUserProfileStore và kịch bản verify_legal_citations khôi phục session theo (telegramId, sessionId) sau khi xóa externalSessionMap (Test ĐỎ)`
- [x] `t3.3: Cài đặt SupabaseUserProfileStore (src/session/supabase-user-profile-store.ts), mở rộng SupabaseSessionStore (findSessionByExternalKey) & wiring trong Gateway/MCP factory để test XANH`
- [x] `t3.4: Cập nhật tài liệu/mẫu Hermes Skill (civiclaw-legal-assistant) để cấm ghi PII vào MEMORY.md/USER.md toàn cục và hướng dẫn gọi get_user_profile / update_user_profile theo telegram_id`
- [x] `t3.5: Rà soát loại bỏ mọi mock khỏi src/, chạy toàn bộ test suite (npm test) và đối soát lại spec.md`
- [x] `t3.6: Kích hoạt Code Review độc lập (/code-review)`
*👉 Lệnh kiểm tra Lát 3:* `npm test`

---

## 📋 Checklist Nghiệm thu Chống Hardcode (Bắt buộc thỏa mãn trước khi Done)
- [x] **Bí mật & Credentials:** Không hardcode API Key, Token, `SERVICE_ROLE_KEY`, Password trong code (dùng `getSupabaseClient(true)` / `process.env`).
- [x] **Endpoints:** Không hardcode URL backend, host DB, port.
- [x] **Số ma thuật (Magic Numbers):** Toàn bộ ngưỡng (`maxFactsPerUser`, `maxNotesPerUser`, `maxNoteLength`, `maxFactValueLength`, `maxExternalUserIdLength`, `defaultChannel`) được định nghĩa qua `UserProfileConfig` và `DEFAULT_USER_PROFILE_CONFIG`.
- [x] **Mock Isolation:** Mọi `telegramId` mẫu (`"1001"`, `"2002"`) chỉ nằm trong `tests/` và `spec.md`, tuyệt đối không lọt vào `src/`.
- [x] **Paths:** Không dùng đường dẫn tuyệt đối dạng `C:\...` hay `D:\...`.

---

## 🛡️ Chốt chặn Thẩm định & Bảo mật (Code Review Gate)
- [x] Kích hoạt Code Review độc lập (`/code-review` trên Antigravity / Claude Code, hoặc `/review` / `@code-reviewer` trên Codex).
- [x] Không còn bất kỳ phát hiện nào ở mức **Critical** hoặc **Important** (đặc biệt kiểm tra RLS `user_profiles` và cô lập `telegramId`).
- [x] Reviewer xác nhận kết luận: **PASS (Ready to merge)**.
