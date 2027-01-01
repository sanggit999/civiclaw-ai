# Spec 048: Gỡ dữ liệu giả, và test không được xanh khi chạy 0 test

Trạng thái: **đã duyệt** 01/01/2027, làm cả 8 chỗ.

## Vấn đề

Khi lỗi, và có chỗ cả khi dữ liệu chỉ rỗng, hệ thống hiển thị **dữ liệu bịa** giống hệt dữ liệu thật. Quy tắc dự án cấm hardcode dữ liệu pháp lý trong `src/` và `admin/`.

| Chỗ | Đang bịa gì | Khi nào |
|---|---|---|
| `admin/app/api/sessions/route.ts` | Phiên chat và tin nhắn | Lỗi, **hoặc DB rỗng** |
| `admin/app/api/stats/route.ts` | 8.666 điều luật, 100% có căn cứ, số phiên | Thiếu cấu hình, lỗi |
| `admin/lib/api-client.ts`: thống kê | 4.715 điều luật, 12 phiên, 48 tin | Lỗi |
| `admin/lib/api-client.ts`: gaps | 3 câu hỏi chưa giải đáp | Lỗi, **hoặc hàng đợi rỗng** |
| `admin/lib/api-client.ts`: cấu hình | 4 tham số hệ thống | Lỗi, hoặc rỗng |
| `admin/lib/api-client.ts`: tra cứu, lĩnh vực | Một điều luật mẫu kèm mức phạt; số đoạn theo lĩnh vực | Mất kết nối gateway |
| `admin/lib/api-client.ts`: kiểm toán hợp đồng | Điểm rủi ro 45 và hai lỗi của một hợp đồng không ai gửi | Mất kết nối gateway |
| `src/agent/civic-law-agent.ts` | Câu trả lời vượt đèn đỏ **sai mức phạt** (800.000 thay vì 4 đến 6 triệu), ghi `isGrounded: true` | Không có RAG pipeline |

Ngoài ra `vitest.config.ts` đặt `passWithNoTests: true`, nên lượt chạy 0 test vẫn báo xanh (IMPOSSIBLE.md D7).

## Hành vi mong muốn

- **Rỗng thì hiện rỗng.** DB không có bản ghi thì trang hiện "Chưa có dữ liệu".
- **Lỗi thì hiện lỗi.** Không đọc được dữ liệu thì route trả mã lỗi, trang hiện thông báo và nút thử lại. Không hiện con số nào thay thế.
- Agent không có RAG pipeline thì trả "chưa đủ căn cứ", `isGrounded: false`, không có trích dẫn.
- `vitest` không tìm thấy test nào thì thoát với mã lỗi.

## Tiêu chí nghiệm thu

1. Given bảng phiên chat rỗng, When mở `/sessions`, Then danh sách rỗng, không có phiên mẫu.
2. Given Supabase lỗi hoặc chưa cấu hình, When gọi `/api/sessions` hoặc `/api/stats`, Then trả mã 5xx, thông báo chung, không lộ lỗi gốc.
3. Given một số liệu thống kê đếm không được, Then route báo lỗi, không thay bằng số mặc định.
4. Given hàng đợi hoặc cấu hình rỗng, Then `/gaps` và `/configs` hiện rỗng.
5. Given gateway mất kết nối, When tra cứu, xem lĩnh vực hoặc kiểm toán hợp đồng, Then hiện lỗi kết nối, không có điều luật, mức phạt hay điểm rủi ro nào.
6. Given agent không có RAG pipeline, When hỏi vượt đèn đỏ, Then `isGrounded: false` và câu trả lời không có số tiền nào.
7. Given bộ lọc không khớp file test nào, When chạy `vitest`, Then mã thoát khác 0.

## Mock-up

```
/sessions (DB rỗng)                 /sessions (DB lỗi)
┌──────────────────────────┐        ┌──────────────────────────────┐
│ Phiên tư vấn             │        │ Phiên tư vấn                 │
│ Chưa có phiên nào.       │        │ ⚠ Không tải được dữ liệu.    │
└──────────────────────────┘        │   [Thử lại]                  │
                                    └──────────────────────────────┘
```

## Test cũ sẽ phải sửa

Một số test hiện đang khẳng định đúng dữ liệu giả. Sửa chúng theo spec này:

- `specs/009-web-admin-astryx/tests/admin-api.test.ts`: chờ 4.715 đoạn, có câu hỏi mẫu khi không có server.
- `specs/012-civic-law-agent/tests/civic-law-agent.test.ts`: chờ câu trả lời chứa "800.000".

## Cần bạn chốt

1. **Phạm vi:** làm cả 8 chỗ (đề xuất), hay chỉ phiên chat, thống kê và câu trả lời viết cứng?

## Rủi ro và giới hạn

- Chạy web admin mà chưa cấu hình Supabase hoặc gateway sẽ thấy lỗi thay vì màn hình có số. Đây là chủ đích.
- Có thể còn test khác dựa vào dữ liệu giả, sẽ lộ ra khi chạy toàn bộ và được liệt kê trong PR.
- Tiêu chí 7 chặn được lượt chạy 0 test. Nguyên nhân chạy từ `d:\` không tìm ra test thì spec này không sửa.

## Không làm trong spec này

- Giới hạn số lần đăng nhập, D5, D6, lỗi gốc ở `/mcp`.
- Đổi giao diện ngoài trạng thái rỗng và lỗi.

## Phát hiện thêm khi viết plan

- `fetchGatewayHealth` bịa 4.715 đoạn khi mất gateway (và khi gateway không trả số). Sửa cùng lát này vì số đó hiện ngay trên Dashboard.
- Chưa sửa, chờ chốt: Dashboard có 5 dòng "hoạt động" viết cứng và thẻ "99.9%".
