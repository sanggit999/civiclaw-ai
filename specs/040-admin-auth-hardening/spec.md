# Spec 040: Siết xác thực web quản trị

Trạng thái: **đã duyệt** (30/12), gồm cả 3 giả định ở cuối.

## Vấn đề

Spec 010 yêu cầu bảo vệ web quản trị và không viết mật khẩu trong mã nguồn. Code hiện tại chưa đạt.

| # | Hiện trạng | Kiểm chứng |
|---|---|---|
| 1 | Lớp bảo vệ đường dẫn không kiểm chữ ký phiên; API `configs`, `gaps`, `sessions`, `stats` không tự kiểm | Đã tái hiện ở lớp middleware, chưa gọi server thật |
| 2 | Mật khẩu, email admin và khoá ký phiên có giá trị mặc định trong code | Đọc code |
| 3 | Mọi tài khoản Supabase đăng nhập được đều là `superadmin` | Đọc code |
| 4 | API trả thông báo lỗi gốc (`configs`, `gaps`, proxy gateway) | Đọc code |

## Hành vi mong muốn

1. Mọi trang và API quản trị chỉ chấp nhận phiên có chữ ký đúng và còn hạn. API trả 401 JSON, trang chuyển về `/login`. Ngoại lệ: `/login`, `/api/auth/*`, tài nguyên tĩnh.
2. Không còn giá trị mặc định trong code. Thiếu `ADMIN_SESSION_SECRET` thì mọi phiên bị từ chối và đăng nhập báo "chưa cấu hình". Thiếu `ADMIN_DEFAULT_EMAIL` hoặc `ADMIN_DEFAULT_PASSWORD` thì tắt tài khoản dự phòng. Tên biến được ghi vào `.env.example`, không ghi giá trị.
3. Tài khoản Supabase chỉ vào được khi có `app_metadata.role` là `superadmin` (trường này người dùng không tự sửa được).
4. Lỗi 500 và 502 trả thông báo chung; chi tiết ghi log máy chủ. Lỗi nhập liệu 400 giữ thông báo nghiệp vụ.

5. Đăng nhập Supabase dùng client riêng, không làm đổi quyền của client dữ liệu (reviewer phát hiện khi review).
6. Trang đăng nhập chỉ chuyển hướng tới đường dẫn nội bộ (reviewer phát hiện khi review).

## Mock-up (dữ liệu minh hoạ)

```text
GET /api/configs   Cookie: admin_session=<tự tạo>
→ 401 {"error":"Phiên đăng nhập không hợp lệ."}

Đăng nhập khi thiếu ADMIN_SESSION_SECRET
→ "Web quản trị chưa được cấu hình. Xem .env.example."
```

## Tiêu chí nghiệm thu

1. Given cookie giả, sai chữ ký hoặc hết hạn, When gọi bất kỳ API quản trị (trừ `/api/auth/*`), Then 401 và không truy vấn DB.
2. Given phiên hợp lệ, Then các API và trang hoạt động như hiện tại.
3. Given không đặt biến `ADMIN_*`, When đăng nhập bằng mật khẩu mặc định cũ, Then bị từ chối.
4. Given tài khoản Supabase không có vai trò `superadmin`, Then bị từ chối.
5. Given Supabase lỗi, When gọi `configs`, `gaps` hoặc proxy không tới gateway, Then phản hồi không chứa thông báo gốc.

6. Given đã đăng nhập Supabase (được hay bị từ chối), Then truy vấn sau đó vẫn dùng service role key.
7. Given `?redirect=` trỏ ra ngoài hoặc là `javascript:`, Then chuyển về `/`.

## Cần bạn xác nhận (đang tạm giả định)

1. Tài khoản dự phòng trong `.env` **vẫn dùng được khi đã nối Supabase**, miễn là bạn đặt biến. Spec 010 ghi nó dành cho lúc offline; nếu làm đúng vậy mà bạn chưa có tài khoản Supabase thì sẽ không đăng nhập được.
2. Bạn sẽ tự gán `app_metadata.role = superadmin` cho tài khoản Supabase trong dashboard (nếu dùng).
3. Gộp việc số 4 (lỗi gốc) vào spec này.

## Rủi ro

- Sau khi cập nhật, mọi phiên đang đăng nhập có thể phải đăng nhập lại.
- Test spec 010 đang dùng mật khẩu mặc định sẽ phải đổi sang đặt tường minh, vì đó là hành vi spec này bỏ đi.
