# Plan 039

## Thiết kế

- `persona.ts`: hằng `ALLOWED_PRONOUNS` và `allowedPronoun(raw: unknown): string | undefined` (chuẩn hoá NFC, không phân biệt hoa thường, dùng lại `sanitizePronoun`). Chỉ áp cho chữ LLM trả; xưng hô admin vẫn qua `sanitizePronoun`.
- `input-router.ts`: `directReply` luôn là `formatPersonalized*(persona)`; bỏ `directReply` khỏi prompt.
- `domain-landscape.ts`: `outOfScopeLabel(query, llmTopic)` trả tên viết sẵn: từ khoá trước, sau đó nhãn LLM chọn trùng đúng danh sách.
- `pipeline.ts`: câu từ chối dùng `outOfScopeLabel`; chủ đề LLM trả ghi `console.info` dạng JSON.
- `civic-law-agent.ts`: tiêu đề vế là `Vế N`.

## Luồng

```mermaid
flowchart LR
  Q[Câu hỏi] --> L[LLM router] -->|intent| T{loại}
  T -->|xã giao| M[mẫu cố định]
  T -->|ngoài phạm vi| D[outOfScopeLabel] --> F[formatHonestFallback]
  L -->|đại từ| A[allowedPronoun] --> M
```
