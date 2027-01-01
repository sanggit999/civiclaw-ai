# Spec 050: Số "Tổng" ở /sessions phải là tổng thật

Trạng thái: **đã duyệt** (02/01/2027).

## Vấn đề

`/sessions` ghi "Tổng Phiên Tư Vấn" và "Tổng Tin Nhắn Tương Tác" nhưng chỉ cộng danh sách trả về, mà `GET /api/sessions` giới hạn 30 phiên mới nhất (`limit(30)`).

Chạy thật ngày 02/01/2027: trang hiện **30 phiên, 100 tin**; DB có **104 phiên, 285 tin**. Dashboard hiện đúng 104 và 285.

## Hành vi mong muốn

- Hai thẻ "Tổng" lấy số từ `GET /api/stats`, cùng nguồn với Dashboard. Không thêm route, không đổi dạng phản hồi.
- Danh sách vẫn là 30 phiên mới nhất và ghi rõ như vậy.
- Không đọc được số liệu thì hai thẻ hiện "—" kèm banner "Thử lại"; danh sách và tin nhắn vẫn dùng được.

## Tiêu chí nghiệm thu

1. Given DB có 104 phiên và 285 tin, When mở `/sessions`, Then hai thẻ hiện 104 và 285, danh sách ghi "30 phiên gần nhất".
2. Given `/api/stats` lỗi, Then hai thẻ hiện "—", không cộng số từ danh sách, danh sách vẫn hiện.
3. Given DB có 5 phiên, Then thẻ hiện 5, danh sách ghi "5 phiên gần nhất".
4. Given bấm "Làm mới", Then cả số tổng và danh sách được đọc lại.

## Mock-up

```
┌ Tổng phiên ─┐ ┌ Tổng tin nhắn ─┐
│ 104 phiên   │ │ 285 tin nhắn   │
└─────────────┘ └────────────────┘
┌ Danh sách phiên   [30 phiên gần nhất] ┐
```

## Ngoài phạm vi

Xem 74 phiên cũ hơn (phân trang) là tính năng mới. Đề xuất tách spec riêng nếu bạn cần kiểm toán phiên cũ.
