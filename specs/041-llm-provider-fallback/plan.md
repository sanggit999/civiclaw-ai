# Kế hoạch 041: LLM dự phòng kiểu OpenAI

**Goal:** Gemini lỗi thì phần hiểu câu hỏi và viết câu trả lời vẫn chạy qua một nhà cung cấp khác.
**Architecture:** Một provider kiểu OpenAI và một lớp bọc "chính rồi dự phòng", cùng theo `ILlmProvider`; chỉ nối ở `scripts/start-gateway.mjs`. Không sửa `ModelRegistry`.
**Tech Stack:** TypeScript strict, `fetch` có sẵn, vitest. Không thêm dependency.
**Spec:** [spec.md](spec.md)

## Ràng buộc chung

- Không gắn cứng nhà cung cấp. Thiếu một trong `LLM_FALLBACK_API_KEY`, `LLM_FALLBACK_BASE_URL`, `LLM_FALLBACK_MODEL` → tắt.
- Chỉ bọc router và synthesis. Auditor giữ nguyên.
- Khoá không xuất hiện trong log, lỗi hay phản hồi.

## Chữ ký

```ts
// src/rag/openai-llm-provider.ts
export interface OpenAiLlmConfig {
  apiKey: string;
  baseUrl: string;            // gọi `${baseUrl}/chat/completions`
  model: string;
  timeoutMs: number;
  reasoningEffort?: string; // LLM_FALLBACK_REASONING_EFFORT
  defaultMaxOutputTokens?: number;
  fetchFn?: typeof fetch;
}
export class OpenAiCompatibleLlmProvider implements ILlmProvider {}

// src/rag/fallback-llm-provider.ts
export class FallbackLlmProvider implements ILlmProvider {
  constructor(primary: ILlmProvider, secondary: ILlmProvider) {}
}
export function withLlmFallback(
  primary: ILlmProvider,
  role: 'ROUTER_REWRITE' | 'RAG_SYNTHESIS',
  env?: Record<string, string | undefined>
): ILlmProvider;              // chưa cấu hình → trả chính `primary`
```

- `timeoutMs`: `LLM_FALLBACK_TIMEOUT_MS`, không hợp lệ thì lấy `DEFAULT_ROLE_DEFINITIONS[role].timeoutMs`.
- Body: `model`, `messages` (system từ `systemInstruction`, rồi user), `temperature` mặc định 0.2, `max_tokens`; `reasoning_effort` chỉ gửi khi có đặt.
- `finish_reason: 'length'` hoặc ngoặc vuông dở dang → cắt bằng `sanitizeDanglingBracket` sẵn có.
- Phản hồi không phải 2xx, không có chữ, quá hạn → ném lỗi (chỉ kèm mã HTTP). Lỗi này rơi về trích nguyên văn như hiện nay.

## Luồng

```mermaid
flowchart LR
  A[router / synthesis] --> B[FallbackLlmProvider]
  B --> C[GeminiLlmProvider]
  C -- lỗi bất kỳ --> D[OpenAiCompatibleLlmProvider]
  D -- lỗi --> E[pipeline: trích nguyên văn]
```

## Review Focus

1. Câu hỏi thẩm định hợp đồng có lịch sử phiên đi vào `condenser` (dùng router) → nội dung hợp đồng không được gửi ra ngoài.
2. Model dự phòng trả JSON router bọc trong ```` ``` ```` hoặc kèm lời dẫn → vẫn hiểu được hoặc rơi về luật cố định, không lộ chữ thô.
3. Model dự phòng viết trích dẫn sai định dạng → bị coi là thiếu căn cứ, không hiện như đã kiểm chứng.
4. Trả `200` nhưng rỗng → coi là lỗi, không gửi câu trả lời trống.
5. `baseUrl` có dấu `/` cuối → không thành `//chat/completions`.

## Ảnh hưởng

`/api/v1/health` vẫn báo trạng thái mạch của Gemini, chưa báo đang dùng dự phòng. Khi có dự phòng, `SessionConfig.keepContractTurnsFromLlm` lọc lượt hợp đồng khỏi lịch sử gửi cho LLM và chặn nội dung hợp đồng ở kênh không có công cụ hợp đồng (tiêu chí 8, 9).
