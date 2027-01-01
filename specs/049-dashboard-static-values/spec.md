# Spec 049: Gỡ số liệu và trạng thái viết cứng trên Dashboard

Trạng thái: **đã duyệt** 02/01/2027: bỏ thẻ nhật ký, làm cả header.

## Vấn đề

Spec 048 gỡ dữ liệu giả hiện ra khi lỗi. Dashboard còn dữ liệu giả hiện ra **ngay cả khi mọi thứ chạy tốt**.

| # | Chỗ (`admin/app/page.tsx` nếu không ghi khác) | Đang hiện | Sự thật |
|---|---|---|---|
| 1 | Thẻ "Nhật Ký Tác Nghiệp Thời Gian Thực" | 5 sự kiện "10 phút trước", "Live Stream" | Viết cứng, không có nguồn |
| 2 | Thẻ Gateway | "99.9% Uptime", thanh 99.9%, "HTTP Native :3001" | Không ai đo tỷ lệ này; gateway chết vẫn hiện 99.9% |
| 3 | Thẻ "Độ Chuẩn Xác Trích Dẫn", nút "Kiểm toán Phiên AI (100% Grounded)", dòng phụ thẻ LLM | "100%", "Tuyệt đối", "Zero Bịa đặt" | Không đo |
| 4 | Thẻ phiên: "X% Grounded" (`api/stats/route.ts`) | Tỷ lệ tính trên **mọi** tin nhắn | Tin của người dùng mặc định `is_grounded = true`, nên tỷ lệ bị thổi lên |
| 5 | Thẻ kho dữ liệu | "pgvector 768d", danh sách 7 văn bản viết cứng | Đang chạy bge-m3 1024 chiều |
| 6 | Thẻ LLM | "Google DeepMind" khi không có trạng thái mạch; "gemini-embedding-001" khi không rõ model | Có thể là Groq hoặc Ollama |
| 7 | Bảng endpoint | Cột "Trạng thái": Ready, Streaming, Agentic; "vector 768d" | Không kiểm tra endpoint nào |
| 8 | `components/AdminShell.tsx` (mọi trang) | Nhãn menu "7 Luật", "100% Grounded"; chấm xanh "Online"; "Superadmin", "admin@civiclaw.vn" khi không lấy được người dùng | Không kiểm tra gateway; người dùng bịa |

## Hành vi mong muốn

**Chỉ hiện điều đo được. Không đo được thì bỏ, không thay bằng số khác.**

| # | Xử lý |
|---|---|
| 1 | Bỏ cả thẻ; bảng endpoint rộng hết hàng |
| 2 | Giá trị là thời gian chạy thật lấy từ `health.uptimeSeconds`; mất gateway hiện "—"; bỏ thanh và cổng |
| 3 | Bỏ thẻ; bỏ các chữ "100%" và "Zero Bịa đặt". Tỷ lệ có căn cứ chỉ còn ở thẻ phiên |
| 4 | Chỉ tính tin nhắn `role = 'assistant'`; chưa có thì `null` ("Chưa có tin nhắn") |
| 5 | Nhãn "pgvector (N)" không ghi số chiều; dòng phụ là số văn bản lấy từ `/domains`, không lấy được thì bỏ |
| 6 | Không rõ thì không hiện tên |
| 7 | Bỏ cột "Trạng thái" và số chiều; bảng chỉ là danh mục tài liệu |
| 8 | Chấm trạng thái theo `/health` thật ("Online", "Mất kết nối", "Đang kiểm tra"); không lấy được người dùng thì không hiện tên và email |

## Tiêu chí nghiệm thu

1. Given mất gateway, When mở Dashboard, Then không có "99.9", "100%", "Online", "Google DeepMind"; thẻ Gateway hiện "—".
2. Given trang vừa dựng, chưa tải xong, Then không có sự kiện hoạt động và không có các chuỗi ở tiêu chí 1.
3. Given 1 câu hỏi người dùng và 1 câu trả lời không có căn cứ, When gọi `/api/stats`, Then `groundedRatioPercent` là 0, không phải 50.
4. Given health báo uptime 125 giây, Then thẻ Gateway hiện "2 phút".
5. Given không lấy được người dùng hiện tại, Then header không có "Superadmin" hay email.

## Mock-up

```
┌ Gateway ──────┐ ┌ Kho dữ liệu ───┐ ┌ Mô hình LLM ─┐
│ 2 giờ 5 phút  │ │ 8.666 chunks   │ │ <tên model>  │
│ ONLINE        │ │ pgvector (8.666)│ │ Circuit: ... │
└───────────────┘ │ 7 văn bản      │ └──────────────┘
                  └────────────────┘
┌ Phiên tư vấn ─┐ ┌ Khoảng trống ──┐
│ 12 phiên      │ │ 3 chờ xử lý    │
│ 80% Grounded  │ │                │
└───────────────┘ └────────────────┘
[Bảng endpoint rộng hết hàng, không có cột trạng thái]
```

## Giới hạn

- Câu chào và câu hỏi lại cũng được lưu `is_grounded = true`. Bảng `chat_messages` không có cột phân biệt, nên tỷ lệ ở mục 4 vẫn cao hơn thực tế một phần. Sửa cần migration, để ngoài spec này.
- Câu mô tả trang chứa "100% trích dẫn" ở `/sessions` là khẩu hiệu, không phải số liệu; đề xuất bỏ cùng lát này.

## Cần bạn chốt

1. **Thẻ nhật ký hoạt động:** bỏ hẳn (đề xuất), hay làm nhật ký thật từ DB? Nhật ký thật là tính năng mới, nên tách spec riêng.
2. **Mục 8 (`AdminShell`):** nằm ngoài Dashboard nhưng hiện trên mọi trang. Đề xuất làm cùng.

## Phát hiện thêm khi review

- Thanh tiến trình thẻ LLM (40/70/100) là số bịa: bỏ.
- "Real-time Live" vẫn nhấp nháy khi mất gateway: đổi thành "Tự làm mới".
- Thanh tiến trình chỉ vẽ khi có số đo.
