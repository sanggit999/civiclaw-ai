# Spec 044: Không để người gọi tự bỏ qua ngưỡng tin cậy

Trạng thái: **đã duyệt (31/12)**. Xử lý mục D3 trong `IMPOSSIBLE.md`.

## Vấn đề

1. `POST /api/v1/search` nhận `mode: "admin"` từ bất kỳ ai có `GATEWAY_API_KEY`. Chế độ này bỏ qua ngưỡng tin cậy, trả cả kết quả yếu và cho duyệt toàn kho. Chỉ khách app bị ép về `citizen` (spec 035).
2. `search_legal_db` của `/mcp` không áp ngưỡng: có đoạn luật nào khớp dù yếu vẫn trả `isFound: true`. Agent nhận và trích dẫn như căn cứ.

## Hành vi mong muốn

- `mode: "admin"` chỉ được nhận khi request có đúng `x-admin-token` bằng `GATEWAY_ADMIN_SECRET`, giống `reload-config`. Thiếu hoặc sai thì trả **403**, không âm thầm đổi chế độ.
- Khách app gửi `mode: "admin"` vẫn bị ép về `citizen` như hiện nay.
- Gateway không đặt `GATEWAY_ADMIN_SECRET` thì giữ hành vi cũ (chạy local).
- `search_legal_db` dùng cùng ngưỡng với tra cứu REST (đổi được bằng `reload-config`). Điểm dưới ngưỡng thì `isFound: false`, `chunks: []`, kèm câu báo chưa đủ căn cứ.

Web admin không phải sửa: proxy của nó đã gửi `x-admin-token`, và `.env` của bạn đã đặt khoá này ở cả hai nơi.

## Tiêu chí nghiệm thu

1. **Chặn.** Given có admin secret, When gọi bằng `x-api-key` với `mode: "admin"` mà không có token, Then 403 và không tra cứu.
2. **Admin dùng được.** Given đúng `x-admin-token`, Then duyệt kho và nhận kết quả dưới ngưỡng như trước.
3. **App không đổi.** Given khoá app gửi `mode: "admin"`, Then 200, xử lý như `citizen`.
4. **Người dân không đổi.** Given không gửi `mode`, Then như trước.
5. **MCP áp ngưỡng.** Given điểm cao nhất dưới ngưỡng, Then `isFound: false` và không có đoạn luật; đạt ngưỡng thì như trước.

## Mock-up

```
POST /api/v1/search {"query":"", "mode":"admin"}   x-api-key
→ 403 { "code": "FORBIDDEN", "message": "Chế độ quản trị cần x-admin-token." }

MCP search_legal_db {"query":"..."}  (điểm 0.43, ngưỡng 0.65)
→ { "isFound": false, "chunks": [], "message": "Hệ thống chưa tìm thấy căn cứ..." }
```

## Giới hạn và rủi ro

- **MCP sẽ trả ít kết quả hơn.** Khi embedding đang lỗi 403, tra cứu chỉ theo từ khoá nên nhiều câu diễn đạt tự nhiên sẽ rơi xuống dưới ngưỡng. Đây là đúng nguyên tắc "chỉ trả lời khi có căn cứ", nhưng agent sẽ thấy rõ.
- Kết quả MCP đã cache trước khi sửa còn sống đến hết hạn cache.
- Công cụ hoặc script nào đang gọi `mode: "admin"` chỉ bằng `x-api-key` sẽ bị 403.

## Không làm trong spec này

- D5 (cache sống lại sau khi restart), D6, D8.
- Phân quyền các route khác giữa `GATEWAY_API_KEY` và admin.
