# Spec 052: Giới hạn số lần thử đăng nhập web admin

Trạng thái: **đã duyệt** (02/01/2027).

## Vấn đề

1. `POST /api/auth/login` không giới hạn số lần thử, nên dò mật khẩu được không giới hạn.
2. Server trả "Mật khẩu quản trị không chính xác" khi email đúng và câu khác khi email sai, nên người lạ biết được email nào là admin.
3. Trang đăng nhập hiện "HTTP 401: Unauthorized" thay vì câu tiếng Việt của server (đọc code, chưa chụp màn hình).

## Hành vi mong muốn

- Sai **5 lần** với cùng một email thì khoá email đó **15 phút**: trả HTTP 429 kèm `Retry-After`, không kiểm mật khẩu nữa, kể cả mật khẩu đúng.
- Đăng nhập đúng thì xoá bộ đếm.
- Lần thử được tính **trước** khi kiểm mật khẩu, để gửi nhiều lệnh cùng lúc không lách được.
- Email tồn tại hay không đều bị đếm và nhận cùng một câu.
- Sai mật khẩu và sai email đều trả "Email hoặc mật khẩu không chính xác."
- Trang đăng nhập hiện đúng câu của server.
- Bộ đếm giữ tối đa 10.000 email. Không bao giờ xoá mục còn hạn; đầy thì email mới nhận 429.
- Email chứa ký tự ngoài ASCII nhận 400.

## Tiêu chí nghiệm thu

1. Given đã sai 5 lần, When thử lần 6 với mật khẩu đúng, Then 429 kèm `Retry-After`.
2. Given đang bị khoá, When qua 15 phút, Then đăng nhập đúng được.
3. Given 20 lệnh sai gửi cùng lúc, Then nhiều nhất 5 lệnh được kiểm mật khẩu.
4. Given email không tồn tại, Then bộ đếm và câu trả lời giống hệt email có thật.
5. Given viết hoa hoặc thêm khoảng trắng vào email, Then vẫn tính chung một bộ đếm.
6. Given đăng nhập sai trên giao diện, Then banner hiện câu tiếng Việt, không phải "HTTP 401".

## Mock-up

```
┌ Không thể đăng nhập ───────────────────────┐
│ Thử sai quá nhiều lần. Thử lại sau 15 phút.│
└────────────────────────────────────────────┘
```

## Cần chốt

**Đầy bộ đếm (chốt sau review).** Xoá mục còn hạn để lấy chỗ khiến giới hạn bị lách hoàn toàn. Đánh đổi đã duyệt: ai gửi đủ 10.000 email rác thì chặn được đăng nhập của email chưa có trong bộ đếm trong 15 phút. Nếu họ bơm lại mỗi khi mục hết hạn (khoảng 11 request/giây) thì bị chặn liên tục, và khởi động lại admin chỉ thoát được tới lần bơm kế tiếp. Khoá một email cụ thể cũng lặp lại được như vậy.

**Đếm theo email, không theo IP.** Admin không đứng sau proxy tin cậy, nên IP lấy từ header là thứ người gọi tự khai được. Đánh đổi: ai biết email của bạn có thể cố ý làm bạn bị khoá 15 phút. Lối thoát: khởi động lại admin.

## Ngoài phạm vi

- Bộ đếm nằm trong RAM: restart là xoá, chạy nhiều instance thì không dùng chung. Đủ cho một instance.
- So sánh mật khẩu dự phòng chưa dùng phép so thời gian cố định.
