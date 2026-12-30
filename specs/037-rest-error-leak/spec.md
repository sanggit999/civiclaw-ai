# Spec 037: API REST không lộ lỗi nội bộ

Trạng thái: **đã duyệt** (30/12).

## Vấn đề

Spec 036 mới vá chat stream. Các API REST vẫn trả thông báo lỗi gốc (Supabase, parser, thư viện) cho client.

## Hành vi mong muốn

### Lỗ hổng đã rà (ngày 30/12, đọc code, chưa gọi thử)

| Route | Đang trả về client | Ai gọi được |
|---|---|---|
| `GET /api/v1/health` | Thông báo lỗi Supabase trong `database.status`, `dependencies.database` | **Bất kỳ ai, không cần khoá** |
| `POST /api/v1/search` | `err.message` (500) | Khoá gateway |
| `GET /api/v1/domains` | `err.message` (500) | Bất kỳ ai, không cần khoá |
| `POST /api/v1/chat` | `err.message` (500) | Khoá gateway |
| `contracts/audit`, `versions`, `compare` | `err.message` (500) | Quản trị |
| `POST /api/v1/search/reload-config` | `err.message` (500) | Quản trị |
| Mọi route (catch-all của router) | `err.message` (500), kể cả khi client gửi JSON sai | Tuỳ route |

Hành vi cần đạt, áp dụng cho **mọi** dòng trên, không chỉ route app gọi:
- Lỗi 500 trả thông báo chung tiếng Việt, giữ nguyên `code` hiện có, kèm `requestId`.
- Chi tiết lỗi ghi vào log máy chủ cùng `requestId`.
- `health` chỉ trả `healthy`, `degraded` hoặc `unreachable`.
- JSON sai cú pháp trả 400, không phải 500.
- Thông báo nghiệp vụ 4xx (thiếu `query`, trùng nội dung, không tìm thấy hồ sơ) giữ nguyên.

Ngoài phạm vi: công cụ hồ sơ người dùng trong `/mcp` cũng trả `err.message`. `/mcp` cũng trả chi tiết parser (400) khi body sai. App không gọi được route này.

## Mock-up (dữ liệu minh hoạ)

```json
{ "success": false,
  "error": { "code": "SEARCH_ENGINE_ERROR", "statusCode": 500,
             "message": "Hệ thống gặp sự cố. Vui lòng thử lại sau.",
             "details": { "requestId": "..." } } }
```

## Tiêu chí nghiệm thu

1. Given Supabase hoặc search engine ném lỗi, When gọi route trong bảng, Then phản hồi không chứa thông báo gốc, giữ `code`, có `requestId`, và log máy chủ có chi tiết kèm cùng `requestId`.
2. Given Supabase lỗi, When gọi `GET /api/v1/health`, Then chỉ thấy `degraded` hoặc `unreachable`; log có chi tiết.
3. Given body JSON sai cú pháp, When gọi route nhận JSON (trừ `/mcp`), Then nhận 400.
4. Given lỗi nghiệp vụ 4xx hoặc 501 hiện có, Then thông báo giữ nguyên.

## Rủi ro

Web quản trị chỉ còn thấy thông báo chung khi lỗi 500; tra chi tiết trong log gateway theo `requestId`.
