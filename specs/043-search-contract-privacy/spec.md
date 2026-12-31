# Spec 043: Không gửi đoạn văn bản dán vào ô tra cứu ra dịch vụ embedding

Trạng thái: **đã duyệt (31/12), nhận diện rộng**. Xử lý mục D9 và D10 trong `IMPOSSIBLE.md`.

## Vấn đề

1. **D9.** `POST /api/v1/search` chạy bộ tra cứu lai cho mọi câu. Khi điểm từ khoá chưa đủ cao, bộ này gửi nguyên câu cho dịch vụ embedding của Gemini. Người dân dán điều khoản hợp đồng vào ô tra cứu thì nội dung đó ra ngoài. Chat đã chặn (spec 041), tra cứu thì chưa. Kết luận từ đọc code, test ở spec này sẽ xác nhận.
2. **D10.** Công cụ `search_legal_db` của `/mcp` không ghi câu hỏi vào hàng đợi, nhưng ở đường từ khoá vẫn trả thông báo "đã được tự động ghi nhận".

## Hành vi mong muốn

- `/api/v1/search` nhận câu có dấu hiệu **dán văn bản** thì chỉ tra theo từ khoá ngay trong gateway, không gọi embedding. Người dùng vẫn nhận kết quả, không bị từ chối.
- Dấu hiệu dán văn bản dùng lại luật của spec 041: đoạn dài sau dấu `:` hoặc trong ngoặc kép, hoặc đánh số "Điều N:" / "Điều N.".
- Câu hỏi thường vẫn tra cứu lai như cũ.
- `/mcp` không tìm thấy thì trả thông báo không nhắc đến hàng đợi.

## Tiêu chí nghiệm thu

1. **Không gửi ra ngoài.** Given gateway có bộ tra cứu lai, When tra cứu một đoạn điều khoản dán vào (có hoặc không kèm chữ "kiểm tra"), Then bộ tra cứu lai không được gọi, phản hồi vẫn 200.
2. **Câu thường không đổi.** Given câu "vượt đèn đỏ xe máy phạt bao nhiêu", Then bộ tra cứu lai được gọi.
3. **Không đổi hàng đợi.** Given đoạn hợp đồng kèm ý nhờ rà soát, Then vẫn không ghi vào `unresolved_queries` (như spec 042).
4. **MCP nói đúng.** Given `search_legal_db` không tìm thấy ở đường từ khoá, Then `message` không chứa "ghi nhận".

## Mock-up

```
App > Tra cứu: "Điều 5. Người lao động phải đặt cọc 10 triệu đồng"
   → kết quả theo từ khoá (hoặc "không tìm thấy"); không gọi dịch vụ ngoài
```

Giao diện app không đổi.

## Cần bạn chốt

**Nhận diện rộng hay hẹp cho việc không gửi ra ngoài?**
- **Rộng (đề xuất):** chỉ cần giống văn bản dán vào. Bắt được cả điều khoản dán không kèm lời nhờ. Giá phải trả: vài câu hỏi dài có dấu `:` chỉ được tra theo từ khoá, kết quả kém hơn một chút.
- **Hẹp:** phải kèm ý "kiểm tra, rà soát" như chat. Kết quả tra cứu giữ nguyên, nhưng điều khoản dán trơn vẫn ra ngoài.

## Giới hạn đã biết

- Đây là luật từ khoá, nên nhiều dạng dán **vẫn được gửi đi**: đoạn dán trơn; tiêu đề "ĐIỀU 5" không kèm `.` hoặc `:` (hoặc "Điều 5 -", "Điều 5)"); "điều 5." viết thường; đánh số "5.1."; dấu `：`, `«»`, `‘’`, `„“`; ngoặc kép lồng nhau; dấu `:` nằm cuối đoạn.
- Ngược lại, câu thường kiểu "cho em hỏi: ..." chỉ được tra theo từ khoá.
- Đoạn điều khoản dán trơn, không kèm ý nhờ rà soát, vẫn có thể được lưu vào hàng đợi trong DB của hệ thống (không ra bên thứ ba).

## Không làm trong spec này

- Tra cứu qua `/mcp` vẫn dùng embedding cho mọi câu: người gọi là agent có khoá đầy đủ, không phải người dân.
- Chat không đổi.
- D3 (`mode: "admin"` bỏ qua ngưỡng).
