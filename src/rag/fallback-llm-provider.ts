import { ILlmProvider, LlmGenerateOptions, LlmGenerateResult } from './types.js';
import { OpenAiCompatibleLlmProvider } from './openai-llm-provider.js';
import { DEFAULT_ROLE_DEFINITIONS } from './model-registry.js';

/** Vai trò được phép dự phòng. Thẩm định hợp đồng cố ý không có trong danh sách. */
export type FallbackRole = 'ROUTER_REWRITE' | 'RAG_SYNTHESIS';

/** Thử provider chính; lỗi vì bất kỳ lý do nào thì thử provider phụ đúng một lần. */
export class FallbackLlmProvider implements ILlmProvider {
  constructor(
    private primary: ILlmProvider,
    private secondary: ILlmProvider
  ) {}

  async generate(prompt: string, options?: LlmGenerateOptions): Promise<LlmGenerateResult> {
    try {
      return await this.primary.generate(prompt, options);
    } catch (error) {
      // Chỉ ghi mã HTTP: thông báo lỗi gốc có thể chứa URL kèm khoá
      const status = String(error instanceof Error ? error.message : error).match(/\b[45]\d\d\b/)?.[0];
      console.warn(`[LLM] Gemini lỗi ${status ?? '(không rõ mã)'}, chuyển dự phòng`);
      return this.secondary.generate(prompt, options);
    }
  }
}

/** Bọc provider chính bằng dự phòng nếu đủ cấu hình, ngược lại trả đúng provider chính. */
export function withLlmFallback(
  primary: ILlmProvider,
  role: FallbackRole,
  env: Record<string, string | undefined> = process.env
): ILlmProvider {
  const apiKey = env.LLM_FALLBACK_API_KEY;
  const baseUrl = env.LLM_FALLBACK_BASE_URL;
  const model = env.LLM_FALLBACK_MODEL;
  if (!apiKey || !baseUrl || !model) return primary;

  // Giá trị sai (âm, lẻ, chữ) thì dùng mặc định, không để AbortSignal ném lỗi ở mọi lời gọi
  const configured = Number(env.LLM_FALLBACK_TIMEOUT_MS);
  const timeoutMs =
    Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_ROLE_DEFINITIONS[role].timeoutMs;
  return new FallbackLlmProvider(
    primary,
    new OpenAiCompatibleLlmProvider({
      apiKey,
      baseUrl,
      model,
      timeoutMs,
      reasoningEffort: env.LLM_FALLBACK_REASONING_EFFORT,
    })
  );
}
