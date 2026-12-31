import { ILlmProvider, LlmGenerateOptions, LlmGenerateResult } from './types.js';
import { sanitizeDanglingBracket } from './gemini-llm-provider.js';

const DEFAULT_TEMPERATURE = 0.2;
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

export interface OpenAiLlmConfig {
  apiKey: string;
  /** Gọi tới `${baseUrl}/chat/completions` */
  baseUrl: string;
  model: string;
  timeoutMs: number;
  defaultMaxOutputTokens?: number;
  /** Chỉ cho model suy luận: mức thấp để không tiêu hết giới hạn token trước khi trả lời */
  reasoningEffort?: string;
  fetchFn?: typeof fetch;
}

interface ChatCompletionBody {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { total_tokens?: number };
}

/**
 * Nhà cung cấp LLM kiểu OpenAI (`chat/completions`), không gắn với hãng nào.
 * Thông báo lỗi chỉ chứa mã HTTP, không bao giờ chứa khoá hay nội dung phản hồi.
 */
export class OpenAiCompatibleLlmProvider implements ILlmProvider {
  constructor(private config: OpenAiLlmConfig) {}

  async generate(prompt: string, options?: LlmGenerateOptions): Promise<LlmGenerateResult> {
    const { apiKey, baseUrl, model, timeoutMs } = this.config;
    const messages = [
      ...(options?.systemInstruction ? [{ role: 'system', content: options.systemInstruction }] : []),
      { role: 'user', content: prompt },
    ];
    const fetchFn = this.config.fetchFn ?? fetch;
    // Một tín hiệu cho cả lúc chờ header lẫn lúc đọc body
    const signal = AbortSignal.timeout(timeoutMs);

    let response: Response;
    let body: ChatCompletionBody;
    try {
      response = await fetchFn(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages,
          temperature: options?.temperature ?? DEFAULT_TEMPERATURE,
          max_tokens:
            options?.maxOutputTokens ?? this.config.defaultMaxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
          ...(this.config.reasoningEffort && { reasoning_effort: this.config.reasoningEffort }),
        }),
        signal,
      });
      body = response.ok ? ((await response.json()) as ChatCompletionBody) : {};
    } catch {
      throw new Error(
        signal.aborted ? `LLM dự phòng quá hạn sau ${timeoutMs}ms` : 'LLM dự phòng lỗi kết nối hoặc phản hồi hỏng'
      );
    }

    if (!response.ok) {
      throw new Error(`LLM dự phòng lỗi HTTP ${response.status}`);
    }

    const choice = body.choices?.[0];
    const text = sanitizeDanglingBracket(choice?.message?.content?.trim() ?? '');
    if (!text) {
      throw new Error('LLM dự phòng trả về nội dung rỗng');
    }

    return { text, tokensUsed: body.usage?.total_tokens, finishReason: choice?.finish_reason };
  }
}
