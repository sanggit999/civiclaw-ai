# Spec 051: `/health` phải báo đúng khi DB hỏng

Trạng thái: **đã duyệt** (02/01/2027), gồm đề xuất ở mục "Cần chốt".

## Vấn đề

`src/api/controllers/health-controller.ts` đã thử truy vấn DB và ghi `dependencies.database` là `degraded` hoặc `unreachable`, nhưng `status` ở đầu phản hồi luôn là `"ok"`. Admin (header và Dashboard) chỉ nhìn `status`, nên DB hỏng vẫn hiện "ONLINE". Trạng thái "Suy giảm" đã có sẵn trên giao diện nhưng không bao giờ xuất hiện.

Hai lỗi cùng chỗ:
- Chạy không có cấu hình DB thì vẫn báo `database: connected`.
- Truy vấn ping không có giới hạn thời gian: DB treo thì admin chờ hết 5 giây rồi báo "Mất kết nối", trong khi gateway vẫn sống.

(Phát hiện khi đọc code; chưa tái hiện bằng DB hỏng thật.)

## Hành vi mong muốn

| Tình huống DB | `dependencies.database` | `status` |
|---|---|---|
| Truy vấn được | `healthy` | `ok` |
| Trả lỗi | `degraded` | `degraded` |
| Không gọi tới được, hoặc quá 3 giây | `unreachable` | `degraded` |
| Không cấu hình | `not_configured` (giá trị mới) | `degraded` |

- HTTP vẫn là **200**: gateway còn sống và trả lời được. Mã lỗi sẽ khiến admin hiểu nhầm thành "Mất kết nối".
- `database.connected` chỉ là `true` khi `healthy`.
- Phản hồi công khai không chứa chi tiết lỗi; chi tiết ghi log.
- `status` chỉ phản ánh DB. Tình trạng LLM giữ ở `dependencies.llm` như hiện nay, vì LLM có dự phòng.
- Không đổi giao diện admin. Bổ sung khi chạy thật: `fetchGatewayHealth` phải gửi `cache: 'no-store'`, nếu không Chrome xếp hàng hai lệnh `/health` trùng nhau (3s + 3s, quá hạn 5s của admin) và tiêu chí 5 trượt.

## Tiêu chí nghiệm thu

1. Given DB truy vấn được, Then `status: "ok"`, `database.connected: true`.
2. Given DB trả lỗi, Then HTTP 200, `status: "degraded"`, thân phản hồi không chứa thông báo lỗi của DB.
3. Given truy vấn ném ngoại lệ hoặc quá 3 giây, Then `database: "unreachable"`, `status: "degraded"`, phản hồi về trong giới hạn.
4. Given không có cấu hình DB, Then `database: "not_configured"`, `connected: false`, `status: "degraded"`.
5. Given `status: "degraded"`, Then header admin hiện "Suy giảm" (không phải "Mất kết nối").

## Mock-up

```json
{ "status": "degraded",
  "dependencies": { "database": "unreachable", "llm": "ready" },
  "database": { "connected": false, "status": "unreachable" } }
```

## Cần chốt

Tiêu chí 4 trái với test của spec 008, đang mong `HealthController()` không có DB trả `status: "ok"`. Đề xuất: sửa test đó. Không có DB thì gateway chỉ tra từ khoá trên file `data/processed/` và giữ phiên trong RAM (restart là mất), nên báo "Suy giảm" là đúng.

## Ngoài phạm vi

- Kiểm tra Ollama (embedding) có đang chạy không.
- `chunkCount` và `embeddedChunkCount` đo lúc khởi động, không đo lại khi DB hỏng.
