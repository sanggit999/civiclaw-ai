# Spec 036: Sự kiện `error` của SSE không lộ chi tiết nội bộ

## Vấn đề
`SseStreamWriter.sendError` gửi nguyên `message` và `stack` về client, lộ đường dẫn máy chủ, host DB và cấu trúc mã nguồn. Người gọi `POST /api/v1/chat/stream` đều nhận được.

## Hành vi mong muốn
Client chỉ nhận một thông báo chung. Chi tiết lỗi được ghi ở log máy chủ. Áp dụng cho sự kiện `error` và cho `thoughtTrace`, `answer` khi công cụ của agent lỗi.

## Tiêu chí nghiệm thu
- **Given** pipeline ném lỗi khi đang stream, **Then** sự kiện `error` chỉ có `{ "message": <thông báo chung> }`, không có `stack` hay nội dung lỗi gốc.
- **Given** lỗi đó, **Then** máy chủ ghi log lỗi gốc.
- **Given** lỗi không phải `Error` (object, chuỗi), **Then** cũng không gửi nguyên về client.

- **Given** công cụ agent lỗi một lần hoặc mọi lần, **Then** phản hồi không chứa nội dung lỗi gốc; khi lỗi mọi lần vẫn hiện thông báo bảo trì.

## Mock-up
```text
event: error
data: {"message":"Hệ thống gặp sự cố khi xử lý câu hỏi. Vui lòng thử lại sau."}
```

## Ngoài phạm vi
Vẫn gửi nguyên thông báo lỗi, cần xử lý riêng: REST 500 của chat, contracts, search; catch-all của router (`src/api/router.ts`); trạng thái DB ở health check (`health-controller.ts`).
