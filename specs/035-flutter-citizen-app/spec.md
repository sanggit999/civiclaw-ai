# Spec 035: App Flutter CivicLaw cho người dân (bản demo)

Trạng thái: **đã duyệt (30/12)**. Đã code lát 1–6; lát 7 (máy thật) đang làm.

## Vấn đề

Người dân cần hỏi luật trên điện thoại. Hiện chỉ có web quản trị và bot Telegram qua Hermes.

## Phạm vi bản 1

| Làm | Để sau |
|---|---|
| Hỏi đáp có trích dẫn, bấm xem nguyên văn | Rà soát hợp đồng |
| Câu trả lời hiện dần (hiệu ứng gõ chữ) | Streaming thật từ model |
| Tra cứu theo từ khoá, lọc lĩnh vực | Chụp biên bản, giọng nói |
| Giao diện bằng widget Flutter thường | Giao diện do AI sinh (A2UI, Genkit) |
| Lịch sử chat lưu trên máy, xoá được | Đăng nhập, đồng bộ, phát hành lên Play Store |

Android, `minSdk` theo mặc định Flutter (24). Mã nguồn đặt tại `mobile/`, tạo mới bằng `flutter create`, chỉ tham khảo cấu trúc repo mẫu MVVM + Riverpod.

## Hành vi mong muốn

### App
- Chỉ gọi gateway, không gọi thẳng Supabase hay Gemini.
- Địa chỉ gateway và khoá app truyền lúc build (`--dart-define`), không viết trong code.
- Trong lúc chờ, hiện tiến trình từ sự kiện `progress`.
- Chỉ hiện dần câu trả lời **đã qua kiểm chứng trích dẫn** ở server; chạm vào để hiện hết ngay. Lịch sử cũ hiện ngay, không chạy hiệu ứng. Chip trích dẫn chỉ hiện sau khi chữ đã hiện hết. Câu trả lời hiển thị được chữ đậm, gạch đầu dòng và tiêu đề Markdown, không lộ ký hiệu.
- Không trả lời được thì nói rõ, không tự suy diễn.
- Luôn hiện dòng "Thông tin tham khảo, không thay thế tư vấn pháp lý".

### Backend (phải làm trước)

| # | Việc | Ghi chú |
|---|---|---|
| 1 | **Khoá app** `GATEWAY_APP_KEY` (tạo mới): chỉ gọi được `POST /api/v1/chat/stream`, `POST /api/v1/search`, `GET /api/v1/domains`, `GET /api/v1/health` | Khoá gateway hiện có toàn quyền, không được đưa vào app |
| 2 | Với khoá app: `/search` bỏ qua `mode: "admin"` do client gửi | Việc D3 trong `IMPOSSIBLE.md` |
| 3 | Với khoá app: giới hạn độ dài `query` của chat và search (cấu hình được) | |
| 4 | Sự kiện `done` thêm `verifiedSources` (tạo mới): `id`, `fullReference`, `docNumber`, `content` | Để bấm xem nguyên văn |

Đã xong ở spec trước, không làm lại: không lộ lỗi nội bộ (036, 037), không nhận ngưỡng tin cậy từ client (038), chữ của LLM router không ra người dùng (039).

## Mock-up (dữ liệu minh hoạ)

```text
┌ CivicLaw ──────── [Xoá] ┐   ┌ Tra cứu ───────────────┐
│ Bạn: Vượt đèn đỏ xe máy │   │ [ thời gian thử việc ] │
│      phạt bao nhiêu?    │   │ (Tất cả)(Lao động)...  │
│ ◌ Đang tra cứu...       │   │ Điều 25 · BLLĐ 2019    │
│ CivicLaw: Phạt ti▌      │   │ "Thời gian thử việc.." │
│ [Điều 7 NĐ 168/2024] ◂──┼─▸ │ Điều 24 · BLLĐ 2019    │
│ ⓘ Chỉ để tham khảo      │   │                        │
│ [ Nhập câu hỏi...  ][➤] │   │                        │
│  Hỏi đáp  |  Tra cứu    │   │  Hỏi đáp  |  Tra cứu   │
└─────────────────────────┘   └────────────────────────┘
        Bấm trích dẫn → tấm trượt hiện nguyên văn điều luật
```

## Tiêu chí nghiệm thu

1. **Hỏi có căn cứ.** Given gateway đang chạy, When gửi câu hỏi trong phạm vi dữ liệu, Then thấy tiến trình, câu trả lời hiện dần và ít nhất một trích dẫn.
2. **Bỏ qua hiệu ứng.** Given câu trả lời đang hiện dần, When chạm vào, Then hiện đầy đủ ngay.
3. **Xem nguyên văn.** Given câu trả lời có trích dẫn, When bấm vào, Then hiện nội dung đoạn luật tương ứng.
4. **Thiếu căn cứ.** Given câu hỏi ngoài phạm vi, Then app báo chưa đủ căn cứ, không hiện trích dẫn.
5. **Nối tiếp.** Given đã hỏi một câu, When hỏi tiếp, Then app gửi lại `sessionId` và giữ ngữ cảnh.
6. **Tra cứu.** Given từ khoá và lĩnh vực, Then hiện danh sách đoạn luật; không có thì báo không tìm thấy.
7. **Lỗi.** Given mất kết nối, quá giới hạn (429) hoặc lỗi server, Then hiện thông báo dễ hiểu và nút thử lại, giữ nguyên câu đã gõ.
8. **Quyền.** Given khoá app, When gọi route khác 4 route ở trên (gồm `reload-config`, `contracts`, `/mcp`, `/api/v1/chat`), Then bị từ chối.
9. **Không vượt ngưỡng.** Given khoá app, When gửi `mode: "admin"` cho `/search`, Then kết quả như `mode: "citizen"`.
10. **Điện thoại thật.** Given cắm USB và `adb reverse tcp:3001 tcp:3001`, Then tiêu chí 1, 3, 6 đạt trên máy thật.

## Giới hạn và rủi ro

- Khoá app vẫn tách được từ file APK. Chấp nhận cho bản demo; phát hành thật cần xác thực người dùng.
- Câu hỏi thiếu căn cứ từ chat được lưu vào `unresolved_queries`, có thể chứa thông tin cá nhân.
- Tra cứu không ra kết quả chỉ ghi vào RAM, không tới `/gaps` (việc D4).
- Embedding mới khoảng 22%, một số câu hỏi sẽ trả lời kém.
- Spec 036 đến 040 mới qua test, chưa chạy với Gemini và DB thật.
- Máy Windows không build được cho iPhone.

## Cần bạn xác nhận (đang tạm giả định)

1. Bản 1 là **demo qua USB**, chưa cho người lạ tải về.
2. Điện thoại của bạn là **Android**.
3. **Không đăng nhập**.
4. PRD (`docs/PRD.md`) đang ghi React Native (Expo) sẽ được sửa thành Flutter.
