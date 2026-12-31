# Tasks 042

Lệnh kiểm tra: `npx vitest run specs/042` (chạy từ `D:\`).

## Lát 1: ghi được (tiêu chí 1, 2, 3)

- [x] Test, rồi code: request không thấy → `record_unresolved_query`; cả hai đường tra cứu; có kết quả thì không ghi.

## Lát 2: ngoại lệ (tiêu chí 4, 5)

- [x] Ghi lỗi vẫn trả 200, `loggedToKnowledgeGap: false`, log không chứa câu hỏi.
- [x] Không ghi: admin, câu quá ngắn, `docNumber`, dán hợp đồng.

## Lát 3: chạy thật (tiêu chí 6)

- [x] `npm test`, `npm run build` pass.
- [x] Gateway và DB thật: tra một câu ngoài dữ liệu hai lần, thấy ở `/gaps` với `hit_count` 2, rồi xoá dòng thử. 31/12: bảng đã có `hit_count` 2 (id 5); người dùng đã xem `/gaps`, dòng thử đã xoá.
- [x] Cập nhật mục D4 trong `IMPOSSIBLE.md`.
- [x] Review độc lập PASS. 31/12: vòng đầu FAIL (thông báo "đã ghi nhận" khi không ghi), đã sửa, kiểm lại PASS.
