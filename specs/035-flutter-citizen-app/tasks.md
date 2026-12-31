# Việc cần làm: 035

Hợp đồng và chữ ký ở [plan.md](plan.md). Mỗi lát: viết test → chạy thấy fail → viết code → chạy pass.

- Test backend chạy bằng PowerShell từ `D:\civiclaw-ai` (ổ viết hoa, nếu không sẽ pass giả).
- Lệnh Flutter chạy trong `mobile/`.
- Commit chỉ khi người dùng yêu cầu.

## Lát 1: Khoá app chỉ mở 4 route

- [x] **File:** `src/api/security-middleware.ts`, `src/api/router.ts`, `.env.example`. Test: `specs/035-flutter-citizen-app/tests/app-key.test.ts` (gọi gateway thật trong bộ nhớ, mock chỉ ở pipeline).
- [x] **Test:**
  - `it('cho khoá app gọi đúng 4 route')` → không 401/403.
  - `it('từ chối khoá app ở route khác')`: `/api/v1/chat`, `reload-config`, `contracts/audit`, `contracts/versions`, `/mcp` → 403, handler không chạy.
  - `it('khoá gateway và admin vẫn toàn quyền')`.
  - `it('chỉ đặt khoá app thì request không khoá bị 401')` ở `/api/v1/search`.
  - `it('ném lỗi khi khoá app trùng khoá toàn quyền')`.
- [x] **Code:** `appKey`, `appRoutes`, `status`, `isAppClient`; router trả 403 `FORBIDDEN` khi `status === 403`; `.env.example` thêm `GATEWAY_APP_KEY=` kèm ghi chú phải đặt cùng `GATEWAY_API_KEY`.
- [x] **Kiểm tra:** `npx vitest run specs/035` → pass.

## Lát 2: Giới hạn khách app và nguyên văn trong `done`

- [x] **File:** `src/api/types.ts`, `controllers/chat-controller.ts`, `controllers/search-controller.ts`, `.env.example`. Test: `tests/app-limits.test.ts`.
- [x] **Test:**
  - `it('khoá app gửi mode admin cho kết quả như citizen')` (criterion 9); query rỗng + `mode:'admin'` → 400.
  - `it('khoá toàn quyền vẫn duyệt được mode admin')`.
  - `it('khoá app: query 2001 ký tự bị 400 ở chat và search, pipeline không được gọi')`; 2000 ký tự thì qua.
  - `it('đọc GATEWAY_APP_MAX_QUERY_LENGTH, giá trị hỏng dùng 2000')`.
  - `it('done có citations và verifiedSources đúng 4 trường')`.
  - `it('done khi không đủ căn cứ có hai mảng rỗng')`.
- [x] **Code:** `appMaxQueryLength`, chặn độ dài, ép `mode`, thêm `citations` + `verifiedSources` vào `done`.
- [x] **Kiểm tra:** `npx vitest run specs/035`, rồi `npm test` và `npm run build` → pass.

## Lát 3: Hỏi và nhận câu trả lời trong app (đường chính)

- [x] **File:** `flutter create --platforms=android --org vn.civiclaw --project-name civiclaw_app mobile`; `config.dart`, `data/sse_parser.dart`, `data/models.dart`, `data/gateway_api.dart` (chỉ `chatStream`), `features/chat/chat_view_model.dart`, `chat_screen.dart`, `main.dart`, manifest. Gói: `flutter pub add flutter_riverpod http`.
- [x] **Test** (`mobile/test/`):
  - `parseSse ghép đúng khi chunk cắt giữa ký tự "ạ" và giữa hai dòng`.
  - `chatStream gửi x-api-key, phát ChatProgress rồi ChatDone, bỏ qua token`.
  - `gửi câu hỏi: hiện tiến trình, câu trả lời, chip trích dẫn, dòng tham khảo` (widget, `MockClient`).
  - `câu hỏi thứ hai gửi lại sessionId` (criterion 5).
  - `đang chờ thì nút gửi bị khoá`.
- [x] **Code:** theo chữ ký trong plan; `maxLength: AppConfig.maxQueryLength` ở ô nhập.
- [x] **Kiểm tra:** `flutter analyze` sạch, `flutter test` pass.

## Lát 4: Hiệu ứng gõ chữ và xem nguyên văn

- [x] **File:** `features/chat/typewriter_text.dart`, `source_sheet.dart`, `logic/find_source.dart`.
- [x] **Test:**
  - `hiện dần rồi đủ; chạm thì đủ ngay` (criterion 1, 2).
  - `không cắt đôi emoji` (duyệt theo `characters`).
  - `findSource: khớp theo số văn bản + Điều + Khoản + Điểm`; `"Điều 1" không khớp "Điều 12"`; không có → `null`.
  - `bấm chip hiện nguyên văn; không khớp thì báo chưa có nguyên văn` (criterion 3).
- [x] **Kiểm tra:** `flutter analyze`, `flutter test` pass.

## Lát 5: Lỗi, thiếu căn cứ, lịch sử

- [x] **File:** `data/chat_history_store.dart`, `data/gateway_api.dart`, `features/chat/`. Gói: `flutter pub add shared_preferences`.
- [x] **Test:**
  - `lỗi mạng, 429, 500, sự kiện error, luồng đứt: đúng thông báo, có Thử lại, câu đã gõ còn nguyên` (criterion 7).
  - `401/403 báo sai cấu hình, không có Thử lại`.
  - `isGrounded sai: báo chưa đủ căn cứ, không chip` (criterion 4).
  - `mở lại app thấy lịch sử, không chạy hiệu ứng`; dữ liệu hỏng → danh sách rỗng; quá 100 tin thì bỏ tin cũ.
  - `Xoá khi đang chờ: câu trả lời muộn không hiện, sessionId được đặt lại`.
- [x] **Kiểm tra:** `flutter analyze`, `flutter test` pass.

## Lát 6: Tra cứu

- [x] **File:** `features/search/`, `data/gateway_api.dart` (`search`, `domains`), `main.dart` (2 tab).
- [x] **Test:**
  - `search gửi query + domain, không gửi mode`.
  - `hiện danh sách đoạn luật; isFound sai thì báo không tìm thấy` (criterion 6).
  - `không tải được lĩnh vực thì vẫn tìm được ở "Tất cả"`.
  - `đổi tab không mất đoạn chat`.
- [x] **Kiểm tra:** `flutter analyze`, `flutter test` pass.

## Lát 7: Chạy thật trên điện thoại

Cần bạn: cắm máy, bật USB debugging; gateway chạy với Gemini và Supabase thật, `.env` đã có hai khoá.

- [x] `mobile/README.md`: lệnh chạy, biến `--dart-define`, không ghi giá trị khoá.
- [x] `docs/PRD.md`: đổi React Native (Expo) thành Flutter.
- [x] `adb reverse tcp:3001 tcp:3001`, rồi `flutter run --dart-define=GATEWAY_APP_KEY=$env:GATEWAY_APP_KEY`.
- [ ] (criterion 1, 3, 6 người dùng xác nhận đạt trên Galaxy A04s ngày 31/12, khi Gemini đang 403; reload-config 403 đã kiểm; còn kiểm admin web) Nghiệm thu criterion 1, 3, 6 trên máy (criterion 10); thử khoá app gọi `reload-config` → 403; admin web vẫn dùng được.
- [x] Review độc lập (`code-reviewer`) PASS, sửa hết Critical/Important.

Bỏ trống ô nghiệm thu nếu chưa chạy trên máy thật; test pass không thay được lát này.
