# Spec 045: Khôi phục tra cứu ngữ nghĩa bằng bge-m3 chạy local

Trạng thái: **đã duyệt** (01/01/2027, chọn ngưỡng chặt: 0,72).

Đo trên DB thật: đúng trong 5 đầu 18/20; vừa đúng vừa đạt ngưỡng 7/20; câu ngoài phạm vi lọt ngưỡng 0/10. Ngưỡng 0,72 chỉ cách câu ngoài phạm vi cao nhất (0,71) một khoảng rất hẹp.

## Vấn đề

Gemini embedding trả 403, nên tra cứu chỉ còn theo từ khoá. Trên 20 câu hỏi tự nhiên, điều luật đúng chỉ vào được 5 kết quả đầu ở 6 câu. Sau spec 044, `/mcp` còn trả "không đủ căn cứ" cho cả câu phổ biến.

## Số đo (01/01/2027, 8.666 đoạn, GTX 1650)

| | Đúng ở kết quả đầu | Đúng trong 5 đầu | Số chiều | Tạo vector cả kho |
|---|---|---|---|---|
| Từ khoá (hiện tại) | 3/20 | 6/20 | | |
| embeddinggemma | 13/20 | 16/20 | 768 | 7 phút |
| **bge-m3** | **14/20** | **18/20** | 1024 | 29 phút |

Mỗi câu hỏi mất thêm khoảng 40 ms khi model đã nạp. 20 câu do trợ lý soạn, đủ để so model, chưa đủ để kết luận độ chính xác của hệ thống.

**Rủi ro chính đo được:** điểm tương đồng của câu đúng và câu ngoài phạm vi **chồng lên nhau**.

- Câu trong phạm vi, kết quả đầu đúng: 0,63 đến 0,77.
- Câu ngoài phạm vi: "vứt rác ra đường" 0,71, "nuôi thú cưng ở chung cư" 0,65, còn lại từ 0,60 trở xuống.

Hằng số hiện tại (coi 0,70 là đủ căn cứ) được chỉnh cho Gemini. Giữ nguyên thì câu "vứt rác" được tính là có căn cứ.

## Hành vi mong muốn

- Chọn nhà cung cấp embedding bằng biến môi trường: `ollama` (mới) hoặc `gemini` (như cũ).
- Câu hỏi và đoạn luật được tạo vector trên máy chạy gateway, không gửi cho dịch vụ embedding bên ngoài.
- Ollama không chạy hoặc lỗi thì tra cứu theo từ khoá như hiện nay, không sập.
- Vector mới nằm ở **cột mới**; cột và 1.905 vector Gemini giữ nguyên để quay lại được.
- Ngưỡng quy đổi độ tương đồng đặt riêng cho từng nhà cung cấp và được đo trên bộ câu hỏi thử lưu trong repo.

## Tiêu chí nghiệm thu

1. Given `ollama` và model đã tải, When tra cứu, Then dùng vector 1024 chiều và không có request nào tới Gemini embedding.
2. Given Ollama tắt, Then tra cứu vẫn trả 200 theo từ khoá.
3. Given bộ câu hỏi thử, Then điều luật đúng nằm trong 5 kết quả đầu ít nhất 17/20 câu.
4. Given bộ câu ngoài phạm vi (ít nhất 10 câu), Then **không câu nào** đạt ngưỡng đủ căn cứ.
5. Given `gemini` hoặc không đặt biến, Then hành vi như trước.
6. Given script tạo vector bị ngắt, When chạy lại, Then chỉ tạo phần còn thiếu.

## Mock-up

```
.env
  EMBEDDING_PROVIDER=ollama
  OLLAMA_BASE_URL=http://localhost:11434
  OLLAMA_EMBEDDING_MODEL=bge-m3

Gateway khởi động:
  Embed=bge-m3 (1024d, 8666/8666 vectors)
```

## Việc bạn phải làm

Chạy một file migration trong Supabase SQL Editor (thêm cột, chỉ mục và hàm tìm kiếm mới). Tôi chỉ có khoá REST nên không đổi cấu trúc bảng được. Migration chỉ **thêm**, không xoá dữ liệu.

## Cần bạn chốt

**Ngưỡng chặt hay rộng?**
- **Chặt (đề xuất):** đạt tiêu chí 4. Một phần câu đúng nhưng điểm thấp sẽ bị báo "chưa đủ căn cứ" nếu từ khoá cũng không khớp.
- **Rộng:** trả lời được nhiều hơn, đổi lại có câu ngoài phạm vi bị tính là có căn cứ.

## Giới hạn đã biết

- Chỉ dùng ngưỡng điểm thì không tách hết được câu đúng và câu ngoài phạm vi. Cần bộ xếp hạng lại (reranker) để làm tốt hơn, để spec sau.
- Câu gõ không dấu vẫn yếu ở bước tra cứu này.
- Máy chạy gateway phải chạy được Ollama.
- Ngưỡng 0,72 được chọn trên chính 10 câu ngoài phạm vi dùng để nghiệm thu, nên 0/10 không phải kiểm chứng độc lập.
- 13/20 câu trong phạm vi chưa vừa đúng điều luật vừa đạt ngưỡng tương đồng.
- Đổi nội dung luật không tự làm mới vector. Phải nạp lại với `--reset-embeddings` (chỉ xoá cột của nhà cung cấp đang chọn) rồi chạy backfill. Cột của nhà cung cấp còn lại vẫn là vector của nội dung cũ.
- "Không gửi ra ngoài" chỉ nói về dịch vụ embedding: câu hỏi vẫn tới Supabase và, khi chat, tới LLM.

## Không làm trong spec này

- Reranker, D5, D6.
- Đổi model sinh câu trả lời.
