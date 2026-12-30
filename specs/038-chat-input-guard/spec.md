# Spec 038: Chat không nhận ngưỡng tin cậy từ client, kiểm tra kiểu đầu vào

Trạng thái: **đã duyệt** (30/12).

## Vấn đề

Phát hiện khi đọc code ngày 30/12, chưa tái hiện trên gateway thật.

1. `POST /api/v1/chat` và `/chat/stream` chuyển `confidenceThreshold` của client xuống pipeline. Gửi `0` là bỏ được chốt chặn "thiếu căn cứ thì không trả lời".
2. Đổi ngưỡng trên `/configs` rồi `reload-config` chỉ cập nhật search engine. Chat vẫn dùng ngưỡng nạp lúc khởi động gateway.
3. `query` không phải chuỗi (`{"query":123}`) trả 500. `sessionId`, `domain` không được kiểm tra kiểu.

## Hành vi mong muốn

- Gateway bỏ qua `confidenceThreshold` trong body chat (không báo lỗi, để client cũ vẫn chạy). Áp dụng cho mọi người gọi, kể cả quản trị.
- Sau `reload-config`, chat dùng ngưỡng mới mà không cần restart.
- `query`, `sessionId`, `domain` sai kiểu trả 400 kèm thông báo nêu tên trường. `sessionId`, `domain` được phép bỏ trống hoặc `null`.

## Mock-up (dữ liệu minh hoạ)

```text
POST /api/v1/chat  {"query":"...","confidenceThreshold":0}
→ 200, vẫn từ chối nếu điểm truy xuất dưới ngưỡng cấu hình

POST /api/v1/chat  {"query":123}
→ 400 BAD_REQUEST  Trường "query" phải là chuỗi ký tự.
```

## Tiêu chí nghiệm thu

1. Given body có `confidenceThreshold`, When gọi `/chat` hoặc `/chat/stream`, Then pipeline không nhận giá trị đó.
2. Given gateway đang chạy với ngưỡng A, When đổi thành B và `reload-config`, Then câu hỏi tiếp theo được đánh giá theo B.
3. Given `query`, `sessionId` hoặc `domain` không phải chuỗi, Then 400 và pipeline không được gọi.
4. Given `sessionId`, `domain` vắng mặt hoặc `null`, Then xử lý như hiện tại.

## Ngoài phạm vi

- Giới hạn độ dài `query` (đang ghi trong spec 035).
- `admin/lib/api-client.ts` vẫn gửi trường này nếu được truyền; gateway bỏ qua nên không hỏng.
