# Spec 042: Câu tra cứu không có kết quả phải vào hàng đợi của Admin

Trạng thái: **đã duyệt (31/12)**. Xử lý mục D4 trong `IMPOSSIBLE.md`.

## Vấn đề

`POST /api/v1/search` (app dùng ở màn tra cứu) không tìm được căn cứ thì chỉ ghi câu hỏi vào bộ nhớ của gateway (`KnowledgeGapQueue`). Trang `/gaps` đọc bảng `unresolved_queries`, nên Admin không bao giờ thấy các câu này, và chúng mất khi gateway khởi động lại. Phản hồi vẫn báo `loggedToKnowledgeGap: true`.

Chat và công cụ MCP `report_legal_gap` đã ghi được vào bảng này.

## Hành vi mong muốn

- Tra cứu chế độ `citizen` không có căn cứ (`isFound: false`) thì ghi câu hỏi vào `unresolved_queries` qua đúng bộ ghi mà chat đang dùng. Câu trùng thì tăng `hit_count`.
- `loggedToKnowledgeGap` chỉ là `true` khi bộ ghi lưu thành công.
- Ghi lỗi không làm hỏng tra cứu: vẫn trả 200, `loggedToKnowledgeGap: false`, có cảnh báo trong log (không in nội dung câu hỏi).

**Không ghi** khi:

| Trường hợp | Lý do |
|---|---|
| Chế độ `admin` | Admin đang thử kho dữ liệu |
| Câu quá ngắn | Không đủ nghĩa (giữ như hiện nay) |
| Có `docNumber` | Đang lọc trong một văn bản, không thấy chưa chắc là kho thiếu |
| Nội dung là đoạn hợp đồng dán vào | Không lưu dữ liệu riêng của người dân; dùng lại luật nhận diện của spec 041 |

## Tiêu chí nghiệm thu

1. **Ghi được.** Given có Supabase, When khách app tra cứu câu không có căn cứ, Then `record_unresolved_query` được gọi một lần với câu đó, và phản hồi có `loggedToKnowledgeGap: true`.
2. **Cả hai đường tra cứu.** Given gateway không có bộ tra cứu lai (hoặc request đi đường từ khoá), Then tiêu chí 1 vẫn đúng.
3. **Có căn cứ.** Given câu có kết quả, Then không ghi.
4. **Ghi thất bại.** Given Supabase trả lỗi, Then phản hồi 200, `loggedToKnowledgeGap: false`.
5. **Không ghi.** Given một trong bốn trường hợp ở bảng trên, Then không gọi bộ ghi và `loggedToKnowledgeGap: false`.
6. **Admin thấy.** Given gateway và DB thật, When tra cứu một câu ngoài dữ liệu, Then câu đó hiện ở trang `/gaps`; tra lại lần nữa thì `hit_count` tăng.

## Mock-up

```
App > Tra cứu: "thủ tục đăng ký nhãn hiệu"
   → Không tìm thấy điều luật phù hợp.

Admin > /gaps
   thủ tục đăng ký nhãn hiệu     Khác     2 lượt     Chưa duyệt
```

Giao diện app và web admin không đổi.

## Cần bạn chốt

1. **Tra cứu có chọn lĩnh vực mà không thấy thì có ghi không?** Đề xuất: **có**. Kho có thể thiếu thật trong lĩnh vực đó, và Admin bỏ qua được câu chọn nhầm lĩnh vực. Rủi ro: hàng đợi có thêm vài câu nhiễu.
2. **Câu dài (mô tả tranh chấp) có lưu nguyên văn không?** Đề xuất: **có**, giống chat hiện nay. Rủi ro: câu có thể chứa tên, số điện thoại mà Admin đọc được. Che thông tin cá nhân là việc chung cho cả chat, nên làm ở spec riêng.

## Giới hạn đã biết

- Khoá app nằm trong APK, ai lấy được có thể bơm câu rác vào hàng đợi; hiện chỉ có giới hạn số request.
- Nhận diện đoạn hợp đồng là luật từ khoá, còn lọt và còn chặn nhầm (xem spec 041).

## Không làm trong spec này

- D3: người gọi tự đặt `mode: "admin"`, và `/mcp` không áp ngưỡng tin cậy.
- Công cụ tra cứu của MCP không tự ghi khoảng trống (đã có `report_legal_gap`).
- Bộ thẩm định hợp đồng ghi điều khoản vào hàng đợi trong RAM (không tới DB, giữ nguyên).
