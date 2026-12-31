# CivicLaw app (Flutter, Android)

Hỏi đáp pháp luật có trích dẫn và tra cứu điều luật qua gateway. Đặc tả: [spec 035](../specs/035-flutter-citizen-app/spec.md).

## Chạy trên điện thoại qua USB

1. Trong `.env` của gateway đặt `GATEWAY_APP_KEY` (khác `GATEWAY_API_KEY`), rồi chạy `npm run start:api`.
2. Bật USB debugging, cắm máy, kiểm tra bằng `adb devices`.
3. Chạy (PowerShell, trong `mobile/`):

```powershell
adb reverse tcp:3001 tcp:3001
flutter run --dart-define=GATEWAY_APP_KEY=$env:GATEWAY_APP_KEY
```

| Biến `--dart-define` | Ý nghĩa | Mặc định |
|---|---|---|
| `GATEWAY_URL` | Địa chỉ gateway | `http://127.0.0.1:3001` |
| `GATEWAY_APP_KEY` | Khoá app | trống |

- Không ghi giá trị khoá vào file trong repo. Khoá vẫn tách được từ APK nên chỉ dùng cho demo.
- HTTP không mã hoá chỉ mở ở bản debug; bản release cần gateway HTTPS.

## Kiểm tra

```powershell
flutter analyze
flutter test
```
