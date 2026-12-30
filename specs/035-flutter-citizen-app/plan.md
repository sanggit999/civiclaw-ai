# Kế hoạch 035: App Flutter CivicLaw cho người dân

> **Người thực thi:** làm theo [tasks.md](tasks.md) bằng `superpowers:subagent-driven-development` hoặc `superpowers:executing-plans`.

**Goal:** App Android để người dân hỏi đáp có trích dẫn và tra cứu điều luật qua gateway hiện có.

**Architecture:** Vá backend trước (khoá app quyền hẹp, `done` kèm nguyên văn), rồi mới dựng app. App chia `data` (gọi gateway, lưu lịch sử) → `view model` (Riverpod) → `view`; logic khó (đọc SSE, khớp trích dẫn) là hàm thuần để test không cần máy.

**Tech Stack:** TypeScript strict, `node:http`, vitest; Flutter 3.50.4 / Dart 3.14.4; `flutter_riverpod`, `http`, `shared_preferences`.

**Spec:** [spec.md](spec.md)

## Ràng buộc chung

- App chỉ gọi gateway. Địa chỉ và khoá truyền bằng `--dart-define=GATEWAY_URL=...` và `--dart-define=GATEWAY_APP_KEY=...`.
- Khoá app chỉ gọi được: `POST /api/v1/chat/stream`, `POST /api/v1/search`, `GET /api/v1/domains`, `GET /api/v1/health`.
- Android, `minSdk` mặc định Flutter (24). Mã nguồn ở `mobile/`.
- Widget Flutter thường (import từ `material_ui`); không Genkit, A2UI, `go_router` (2 tab dùng `NavigationBar` + `IndexedStack`), không sinh mã.
- Luôn hiện "Thông tin tham khảo, không thay thế tư vấn pháp lý".
- Chữ hiển thị và chú thích tiếng Việt; tên trong mã tiếng Anh. Không hardcode URL, khoá, dữ liệu luật.
- Demo bằng bản **debug** qua USB.

## Luồng gọi

```mermaid
sequenceDiagram
  participant V as ChatScreen
  participant M as ChatViewModel
  participant A as GatewayApi
  participant G as Router + SecurityGuard
  participant C as ChatController
  V->>M: send(câu hỏi)
  M->>A: chatStream(query, sessionId)
  A->>G: POST /api/v1/chat/stream (x-api-key: khoá app)
  G->>G: checkAuth: route có trong danh sách khoá app?
  G->>C: handleChatStream
  C-->>A: progress*
  A-->>M: ChatProgress
  C-->>A: done {answer, isGrounded, verifiedSources}
  A-->>M: ChatDone
  M-->>V: câu trả lời hiện dần + chip trích dẫn
  V->>V: bấm chip → findSources() → tấm trượt nguyên văn
```

App **bỏ qua** các sự kiện `token`, `citations`, `query_condensed`, `guided_topics`: `done` đã đủ dữ liệu, hiệu ứng gõ chữ do app tự chạy trên `done.answer`.

## Backend

### Khoá app (`src/api/security-middleware.ts`)

```ts
export interface GatewaySecurityOptions {
  // ...các trường hiện có
  appKey?: string;            // env GATEWAY_APP_KEY, mặc định ''
}

export const DEFAULT_GATEWAY_SECURITY_OPTIONS = {
  // ...các giá trị hiện có
  appRoutes: [
    'POST /api/v1/chat/stream',
    'POST /api/v1/search',
    'GET /api/v1/domains',
    'GET /api/v1/health',
  ],
} as const;

export interface AuthCheckResult { allowed: boolean; reason?: string; status?: 401 | 403; }

/** true nếu request đã được xác thực bằng khoá app (checkAuth đánh dấu vào WeakSet). */
export function isAppClient(req: IncomingMessage): boolean;
```

Quy tắc của `checkAuth`, theo thứ tự:

1. `OPTIONS` → cho qua.
2. Có ứng viên khớp `apiKey`/`adminSecret` → toàn quyền.
3. Có ứng viên khớp `appKey` → đánh dấu khách app; route ngoài `appRoutes` → 403 `FORBIDDEN`.
4. Route công khai → cho qua.
5. Cả ba khoá đều trống → cho qua (dev local).
6. Còn lại → 401.

Constructor **ném lỗi** nếu `appKey` trùng `apiKey` hoặc `adminSecret` (nếu không, khoá trong APK sẽ có toàn quyền).

**Đánh đổi:** đặt `GATEWAY_APP_KEY` là bật xác thực cho cả gateway. Máy dev đang chạy không khoá phải đặt thêm `GATEWAY_API_KEY` (cả `.env` của gateway lẫn `admin/.env.local`), nếu không admin web nhận 401. Proxy admin đã gửi sẵn khoá này.

### Giới hạn khi là khách app

```ts
// src/api/types.ts
export const DEFAULT_APP_MAX_QUERY_LENGTH = 2000;
/** Đọc GATEWAY_APP_MAX_QUERY_LENGTH; giá trị không phải số nguyên dương thì dùng mặc định. */
export function appMaxQueryLength(env?: Record<string, string | undefined>): number;
```

- Chat và search: `isAppClient(req) && query.trim().length > max` → 400 `BAD_REQUEST`, không gọi pipeline.
- Search: `const mode = isAppClient(req) ? 'citizen' : body.mode || 'citizen'`.

### `done.verifiedSources` (`src/api/controllers/chat-controller.ts`)

```ts
verifiedSources: result.isGrounded
  ? (result.verifiedSources ?? []).map(({ id, fullReference, docNumber, content }) =>
      ({ id, fullReference, docNumber, content }))
  : []
```

Chỉ 4 trường này; không gửi `keywords` hay trường nội bộ khác.

### Khách app là người dùng công khai (bổ sung sau review)

- `ContextualRagRequest.allowContractTools = !isAppClient(req)`: chat của app không chạy công cụ so sánh và thẩm định hợp đồng (trước đó biết UUID là đọc được hợp đồng).
- `done` gửi cho app chỉ có `sessionId`, `answer`, `isGrounded`, `citations`, `verifiedSources`; không phát `query_condensed`, `citations`, `guided_topics`.
- Không đủ căn cứ mà câu trả lời còn trích dẫn không kiểm chứng được → thay bằng câu cố định.
- Trả lời bằng tra cứu luật mà không có trích dẫn nào → coi là thiếu căn cứ, thay bằng câu cố định.
- Không gửi nguồn `landscape-*` (tóm tắt viết sẵn, không phải nguyên văn).

## App (`mobile/lib/`)

| File | Trách nhiệm |
|---|---|
| `config.dart` | Đọc `--dart-define`, hằng mặc định |
| `data/sse_parser.dart` | Chuỗi byte → sự kiện SSE |
| `data/models.dart` | DTO và `fromJson` |
| `data/gateway_api.dart` | Gọi 3 API, đổi lỗi HTTP thành `ApiFailure` |
| `data/chat_history_store.dart` | Lưu, đọc, xoá lịch sử |
| `logic/find_source.dart` | Khớp trích dẫn với nguyên văn |
| `features/chat/` | `chat_view_model.dart`, `chat_screen.dart`, `typewriter_text.dart`, `source_sheet.dart` |
| `features/search/` | `search_view_model.dart`, `search_screen.dart` |
| `main.dart` | `ProviderScope`, 2 tab |

### Kiểu và chữ ký

```dart
class AppConfig {
  static const gatewayUrl = String.fromEnvironment('GATEWAY_URL', defaultValue: defaultGatewayUrl);
  static const appKey = String.fromEnvironment('GATEWAY_APP_KEY');
  static const defaultGatewayUrl = 'http://127.0.0.1:3001'; // qua adb reverse
  static const connectTimeout = Duration(seconds: 10);
  static const idleTimeout = Duration(seconds: 90);         // im lặng giữa 2 sự kiện SSE
  static const typewriterStep = Duration(milliseconds: 16);
  static const typewriterChars = 3;
  static const maxStoredMessages = 100;
  static const maxQueryLength = 2000;                       // khớp mặc định server
}

class SseEvent { final String event; final String data; }
Stream<SseEvent> parseSse(Stream<List<int>> bytes);

class Citation { final String fullReference, article, docNumber; final String? clause, point; }
class Source { final String id, fullReference, docNumber, content; }

sealed class ChatEvent {}
class ChatProgress extends ChatEvent { final String message; }
class ChatDone extends ChatEvent {
  final String sessionId, answer; final bool isGrounded;
  final List<Citation> citations; final List<Source> sources;
}

class DomainItem { final String code, name; }
class SearchOutcome { final bool isFound; final List<Source> hits; }

enum FailureKind { network, rateLimited, unauthorized, tooLong, server }
class ApiFailure implements Exception { final FailureKind kind; final String userMessage; }

class GatewayApi {
  GatewayApi({required http.Client client, required String baseUrl, required String appKey});
  Stream<ChatEvent> chatStream({required String query, required String sessionId});
  Future<SearchOutcome> search({required String query, String? domain});
  Future<List<DomainItem>> domains();
}

List<Source> findSources(Citation citation, List<Source> sources);
```

`done` có cả `citations` và `verifiedSources` để app chỉ phải đọc một sự kiện; khi `isGrounded` sai thì cả hai mảng rỗng. Kết quả tra cứu dùng lại `Source` (không có `SearchHit`).

### Khớp trích dẫn (`findSources`)

So không phân biệt hoa thường, bỏ khoảng trắng thừa, trả **danh sách** (đổi từ một nguồn sau review):

1. `fullReference` trùng hẳn.
2. Mọi đoạn cùng văn bản chứa đúng `article` (và `clause`, `point` nếu có). "Điều 1" không khớp "Điều 12".
3. Không có thì lấy đoạn cấp cha nằm trọn trong trích dẫn.
4. Kết quả thuộc từ hai văn bản trở lên, hoặc rỗng → "Chưa có nguyên văn cho trích dẫn này".

### Lỗi và fallback

| Tình huống | `FailureKind` | App làm gì |
|---|---|---|
| Không kết nối được, quá hạn, luồng đứt trước `done` | `network` | Báo mất kết nối + Thử lại |
| 429 | `rateLimited` | Báo gửi quá nhanh + Thử lại |
| 401/403 | `unauthorized` | Báo app cấu hình sai khoá |
| 400 do câu quá dài | `tooLong` | Chặn trước ở ô nhập (`maxLength`) |
| 5xx, sự kiện `error`, JSON hỏng | `server` | Báo lỗi hệ thống + Thử lại |

Câu đã gõ chỉ bị xoá khỏi ô nhập **sau** khi nhận `done`. Lịch sử lưu hỏng → bắt đầu danh sách rỗng, không sập.

### Android

- `INTERNET` trong `android/app/src/main/AndroidManifest.xml`.
- `usesCleartextTraffic="true"` **chỉ** trong `android/app/src/debug/AndroidManifest.xml` (bản release không gửi HTTP trần).
- `android:allowBackup="false"`: lịch sử hỏi luật có thể chứa thông tin cá nhân, không sao lưu lên đám mây.

## Review Focus

1. Gửi liên tiếp khi câu trước chưa xong: chỉ một request chạy, nút gửi bị khoá.
2. Xoá lịch sử khi đang chờ trả lời: câu trả lời về muộn không được hiện lại, `sessionId` mới.
3. Câu trả lời dài hoặc có ký tự ghép/emoji: hiệu ứng gõ chữ không cắt đôi ký tự.
4. Sự kiện SSE bị chia giữa một ký tự tiếng Việt nhiều byte: chữ không vỡ.
5. Build quên `GATEWAY_APP_KEY` với gateway có bật khoá: báo lỗi cấu hình rõ, không lặp "thử lại".

## Ngoài phạm vi, còn tồn

Khoá app vẫn tách được từ APK; câu hỏi thiếu căn cứ vẫn vào `unresolved_queries`; D4–D8 trong [IMPOSSIBLE.md](../../IMPOSSIBLE.md) chưa làm.
