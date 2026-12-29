# Spec 033: Hợp đồng tên bảng và kết quả ghi của hàng đợi khoảng trống tri thức

## Vấn đề
Spec 028 đặt tên bảng `knowledge_gaps` (không tồn tại). Tên này lan sang code, mô tả MCP tool và test; test dùng mock và khẳng định đúng chuỗi sai nên vẫn xanh. Ngoài ra MCP báo `recorded: true` cả khi ghi DB thất bại.

## Hành vi mong muốn
- Hàng đợi là bảng `public.unresolved_queries` (spec 003). Không tạo bảng mới.
- `report_legal_gap` trả nơi lưu thật và `status` đúng theo bản ghi.
- Ghi thất bại thì báo lỗi.
- Chat và MCP dùng chung một nơi lưu; có Supabase thì câu hỏi từ chat cũng vào `/gaps`.

## Tiêu chí nghiệm thu
- **Given** có Supabase, **When** gọi `report_legal_gap`, **Then** `storageTarget = unresolved_queries`, `status = unreviewed`.
- **Given** không có Supabase, **Then** `storageTarget = in_memory_gap_queue`.
- **Given** RPC trả bản ghi toàn `null`, **Then** `recorded = false`.
- **Given** gateway có Supabase, **Then** chat và MCP ghi vào `unresolved_queries`.
- **Given** DB ghi lỗi, **Then** `isError = true`, `recorded = false`.
- **Given** code gọi `.from('<bảng>')` hoặc mô tả tool nhắc tên bảng, **Then** bảng đó phải có `CREATE TABLE` trong `specs/*/*.sql`.
