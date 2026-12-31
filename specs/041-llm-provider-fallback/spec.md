# Spec 041: LLM dự phòng kiểu OpenAI cho backend

Trạng thái: **đã code lát 1–3 (31/12)**, chờ chạy thật. Nhà cung cấp chọn khi cấu hình.

## Kết quả thử AgentRouter (31/12) — không dùng được cho backend

| Lời gọi từ một chương trình Node | Kết quả |
|---|---|
| 3 câu pháp luật tiếng Việt (có dấu, không dấu, viết lại câu) | `400 content-blocked` |
| 1 câu tiếng Anh "Say OK." gửi sau đó | `401 unauthorized client detected` |

AgentRouter không nhận client của backend. Không giả dạng client khác để lách: đó là vượt hạn chế của dịch vụ và có thể khiến khoá bị khoá. Vì vậy spec này dùng một nhà cung cấp **cho phép gọi từ máy chủ**, chọn sau.

## Vấn đề

Backend chỉ gọi Gemini. Ngày 31/12 Google trả `403` (project không còn được dùng free tier), nên app và admin web mất phần hiểu câu đời thường và viết câu trả lời; chỉ còn trích nguyên văn theo từ khoá.

Bot Telegram (Hermes) không bị vì có model dự phòng qua AgentRouter. Backend chưa có đường này.

## Hành vi mong muốn

1. Gemini vẫn là model chính. Khi lời gọi Gemini lỗi **vì bất kỳ lý do nào** (403, 429, 5xx, quá hạn, đang ngắt mạch), thử một lần qua provider kiểu OpenAI (`chat/completions`).
2. Áp cho hai vai trò: hiểu câu hỏi (router) và viết câu trả lời (synthesis).
3. **Không** áp cho thẩm định hợp đồng: không gửi nội dung hợp đồng sang bên thứ ba.
4. Câu trả lời từ provider dự phòng qua đúng bộ kiểm chứng trích dẫn và các chốt của spec 035, 039. Không nới luật nào.
5. Cả hai cùng lỗi → giữ hành vi hiện nay (trích nguyên văn).
6. Không cấu hình dự phòng → hệ thống chạy y như trước.

| Biến môi trường (tạo mới) | Mặc định |
|---|---|
| `LLM_FALLBACK_API_KEY` | trống (tắt) |
| `LLM_FALLBACK_BASE_URL` | trống (tắt) |
| `LLM_FALLBACK_MODEL` | trống (tắt) |
| `LLM_FALLBACK_TIMEOUT_MS` | bằng timeout của vai trò |
| `LLM_FALLBACK_REASONING_EFFORT` | trống (không gửi); model suy luận đặt `low` để khỏi trả rỗng |

Không gắn cứng nhà cung cấp nào; thiếu một trong ba biến đầu thì tính năng tắt.

## Mock-up (dữ liệu minh hoạ)

```text
câu hỏi ─▶ Gemini ─ ok ──────────────▶ kiểm chứng trích dẫn ─▶ trả lời
              └ lỗi ─▶ dự phòng ─ ok ─┘
                            └ lỗi ─▶ trích nguyên văn (như hiện nay)

log: [LLM] Gemini lỗi 403, chuyển dự phòng (<model dự phòng>)
```

## Tiêu chí nghiệm thu

1. Given Gemini trả 403 và có khoá dự phòng, When hỏi trong phạm vi, Then câu trả lời do provider dự phòng viết, có trích dẫn đã kiểm chứng.
2. Given Gemini chạy bình thường, Then không có lời gọi nào sang provider dự phòng.
3. Given provider dự phòng trả trích dẫn không khớp nguồn hoặc không trích dẫn, Then app báo chưa đủ căn cứ.
4. Given cả hai lỗi, Then trả trích nguyên văn như hiện nay, không lộ lỗi ra client.
5. Given không cấu hình dự phòng, Then toàn bộ test cũ pass, không có lời gọi mới.
6. Given thẩm định hợp đồng lúc Gemini lỗi, Then không gọi provider dự phòng.
7. Khoá không xuất hiện trong log, thông báo lỗi hay phản hồi.
8. Given có cấu hình dự phòng, When khách app (không có công cụ hợp đồng) dán nội dung hợp đồng (có đoạn từ 30 ký tự sau dấu ":" hoặc trong ngoặc kép, hoặc dạng "Điều N:" / "Điều N." kèm nội dung), Then trả câu "chưa hỗ trợ thẩm định", không gọi LLM hay tra cứu.
9. Given có cấu hình dự phòng, Then lượt hỏi về hợp đồng và câu trả lời của nó không nằm trong lịch sử gửi cho LLM. Đánh đổi: câu nối tiếp về lượt đó mất ngữ cảnh, kể cả khi Gemini đang chạy tốt.

## Giới hạn đã biết

- Hợp đồng dán không có dấu ":", ngoặc kép hay "Điều N:"/"Điều N." (dạng dấu chấm chỉ nhận khi "Điều"/"Khoản" viết hoa; kể cả đoạn sau ":" ngắn hơn 30 ký tự) vẫn đi ra ngoài; câu hỏi dài viết sau dấu ":" mà bị nhận là hợp đồng thì bị chặn nhầm; đổi lại câu hỏi luật có nhắc tới hợp đồng được trả lời bình thường.
- Đoạn chỉ đánh số cấp con ("Điều 1.1.", "Khoản 2.1") không có dấu ":" vẫn đi ra ngoài; ngược lại, câu hỏi có "Điều 3." viết hoa đứng cuối câu rồi viết tiếp bị chặn nhầm.
- Nhận diện hợp đồng là luật từ khoá: câu trích hợp đồng rồi hỏi "vậy đúng không?" hoặc so sánh không kèm mã hồ sơ vẫn đi ra ngoài như câu hỏi thường.
- Tiêu chí 3 chỉ bảo đảm trên app; `/api/v1/chat` và admin vẫn coi câu trả lời không trích dẫn là có căn cứ (hành vi có sẵn).
- `llmMaxOutputTokens` cấu hình trên admin không áp cho provider dự phòng (dùng 4096).

## Không làm trong spec này

- **Embedding:** dữ liệu đã lưu tạo bằng `gemini-embedding-001`, đổi model thì phải tạo lại toàn bộ. Tra cứu vẫn theo từ khoá cho tới khi khoá Gemini dùng được.
- LLM tự quyết bước tiếp theo (harness): spec sau.
- Cấu hình model của Hermes.

## Rủi ro

- Câu hỏi và lịch sử hội thoại của người dân đi qua nhà cung cấp dự phòng, có thể chứa thông tin cá nhân.
- Mỗi lượt phải chờ Gemini lỗi rồi mới chuyển, chậm thêm khi Gemini hỏng lâu.
- Chất lượng tiếng Việt và khả năng trích dẫn đúng định dạng của model dự phòng chưa được đo.

## Đã chốt (người dùng đồng ý 31/12)

- Gemini là chính, dự phòng chỉ khi Gemini lỗi.
- Thẩm định hợp đồng không dùng dự phòng.
- Bản demo chấp nhận câu hỏi đi qua bên thứ ba (đã đồng ý cho AgentRouter; đổi nhà cung cấp thì hỏi lại).

## Cần làm rõ trước khi viết plan

1. Dùng nhà cung cấp nào (địa chỉ, model, khoá)? Cần kiểu OpenAI `chat/completions` và điều khoản cho phép gọi từ máy chủ.
