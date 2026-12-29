---
trigger: always_on
---
<!--
================================================================================
⚠️ CẢNH BÁO: FILE NÀY ĐƯỢC TỰ ĐỘNG SINH (AUTO-GENERATED) TỪ .claude/
TUYỆT ĐỐI KHÔNG SỬA TAY FILE NÀY!
Chỉnh sửa bản gốc tại: .claude/rules/ponytail.md
Sau đó chạy: npm run sync (hoặc python3 -I scripts/sync-ai-config.py)
================================================================================
-->

# Ponytail và chống hardcode

Trước khi viết code, dừng ở bậc đầu tiên đáp ứng được:
1. YAGNI: chưa cần thì không làm.
2. Dùng lại helper, type, pattern có sẵn trong repo.
3. Thư viện chuẩn TypeScript/Node.js.
4. Tính năng gốc của HTML/CSS, OS, ràng buộc DB.
5. Chỉ dùng dependency đã có trong `package.json`, không cài thêm.
6. Viết được một dòng rõ nghĩa thì viết một dòng.
7. Chỉ viết đủ code để pass test theo spec.

- Sửa bug ở nguyên nhân gốc (hàm dùng chung), không vá từng nơi gọi.
- Không bao giờ cắt: validation tại trust boundary, xử lý lỗi và chống mất dữ liệu, bảo mật, accessibility.

## Hardcode

- **Cấm trong code production (`src/`, `admin/`):** secret, token, mật khẩu (dùng `.env`); URL, host, port (env hoặc config); số và chuỗi ma thuật (hằng có tên hoặc Options); đường dẫn tuyệt đối máy cá nhân; dữ liệu pháp lý sống như mức phạt, điều luật (lấy từ DB).
- **Cho phép:** dữ liệu minh hoạ trong mock-up của `spec.md`, fixture và mock trong `tests/` hoặc `mocks/`, prototype UI tĩnh khi backend chưa có, giá trị mặc định là hằng có tên.
- Mock tạm phải có `// TODO(mock)` và được thay bằng kết nối thật ở lát cắt cuối.
