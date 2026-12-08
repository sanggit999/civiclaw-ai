import { ILlmProvider, LlmGenerateOptions, LlmGenerateResult } from './types.js';
import {
  MIN_LLM_MAX_OUTPUT_TOKENS,
  MAX_LLM_MAX_OUTPUT_TOKENS,
} from '../search/config-loader.js';

export type LlmCircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface LlmCircuitStatus {
  state: LlmCircuitState;
  consecutiveFailures: number;
  remainingCooldownMs: number;
  modelName: string;
  fallbackModel: string;
}

export interface GeminiConfig {
  apiKey?: string;
  modelName?: string;
  fallbackModel?: string;
  apiEndpoint?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  circuitFailureThreshold?: number;
  circuitCooldownMs?: number;
  defaultMaxOutputTokens?: number;
  nowFn?: () => number;
}

export const DEFAULT_GEMINI_CONFIG = {
  modelName: 'gemini-3.8-flash',
  fallbackModel: 'gemini-3.5-flash',
  apiEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
  timeoutMs: 20000, // 20 giây timeout để bảo đảm trải nghiệm người dùng
  circuitFailureThreshold: 3,
  circuitCooldownMs: 30000,
  defaultMaxOutputTokens: 4096,
};

/**
 * Dọn sạch dấu "[" mở dở ở cuối câu trả lời khi LLM bị cắt cụt (ví dụ MAX_TOKENS)
 * để tránh hiển thị chuỗi vỡ "...của [" ra giao diện.
 */
export function sanitizeDanglingBracket(text: string): string {
  const lastOpen = text.lastIndexOf('[');
  if (lastOpen === -1) return text;
  const lastClose = text.lastIndexOf(']');
  if (lastOpen > lastClose) {
    return text.slice(0, lastOpen).trimEnd();
  }
  return text;
}

const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

/**
 * Nhà cung cấp mô hình ngôn ngữ Google Gemini sử dụng Native Fetch
 * Tích hợp Failover Model & Circuit Breaker chống bão 429/503/Timeout
 */
export class GeminiLlmProvider implements ILlmProvider {
  private apiKey: string;
  private modelName: string;
  private fallbackModel: string;
  private apiEndpoint: string;
  private timeoutMs: number;
  private fetchFn: typeof fetch;
  private circuitFailureThreshold: number;
  private circuitCooldownMs: number;
  private defaultMaxOutputTokens: number;
  private nowFn: () => number;
  private consecutiveFailures = 0;
  private circuitOpenedAt: number | null = null;

  constructor(config?: GeminiConfig) {
    this.apiKey =
      config?.apiKey !== undefined ? config.apiKey : (process.env.GEMINI_API_KEY || '');
    this.modelName =
      config?.modelName || process.env.GEMINI_MODEL || DEFAULT_GEMINI_CONFIG.modelName;
    this.fallbackModel =
      config?.fallbackModel ||
      process.env.GEMINI_FALLBACK_MODEL ||
      DEFAULT_GEMINI_CONFIG.fallbackModel;
    this.apiEndpoint = config?.apiEndpoint || DEFAULT_GEMINI_CONFIG.apiEndpoint;
    this.timeoutMs = config?.timeoutMs || DEFAULT_GEMINI_CONFIG.timeoutMs;
    this.fetchFn = config?.fetchFn || globalThis.fetch;
    this.circuitFailureThreshold =
      config?.circuitFailureThreshold ?? DEFAULT_GEMINI_CONFIG.circuitFailureThreshold;
    this.circuitCooldownMs = config?.circuitCooldownMs ?? DEFAULT_GEMINI_CONFIG.circuitCooldownMs;
    this.defaultMaxOutputTokens = DEFAULT_GEMINI_CONFIG.defaultMaxOutputTokens;
    if (config?.defaultMaxOutputTokens !== undefined) {
      this.setDefaultMaxOutputTokens(config.defaultMaxOutputTokens);
    }
    this.nowFn = config?.nowFn || (() => Date.now());
  }

  /**
   * Cập nhật động defaultMaxOutputTokens từ system_configs (kiểm tra 256..32768).
   */
  setDefaultMaxOutputTokens(tokens: number): void {
    if (
      Number.isInteger(tokens) &&
      tokens >= MIN_LLM_MAX_OUTPUT_TOKENS &&
      tokens <= MAX_LLM_MAX_OUTPUT_TOKENS
    ) {
      this.defaultMaxOutputTokens = tokens;
    }
  }

  /**
   * Trạng thái hiện tại của Circuit Breaker để Health/Telemetry theo dõi
   */
  getCircuitState(): LlmCircuitStatus {
    if (this.circuitOpenedAt !== null && this.circuitFailureThreshold > 0) {
      const elapsed = Math.max(0, this.nowFn() - this.circuitOpenedAt);
      if (elapsed < this.circuitCooldownMs) {
        return {
          state: 'OPEN',
          consecutiveFailures: this.consecutiveFailures,
          remainingCooldownMs: this.circuitCooldownMs - elapsed,
          modelName: this.modelName,
          fallbackModel: this.fallbackModel,
        };
      }
      return {
        state: 'HALF_OPEN',
        consecutiveFailures: this.consecutiveFailures,
        remainingCooldownMs: 0,
        modelName: this.modelName,
        fallbackModel: this.fallbackModel,
      };
    }

    return {
      state: 'CLOSED',
      consecutiveFailures: this.consecutiveFailures,
      remainingCooldownMs: 0,
      modelName: this.modelName,
      fallbackModel: this.fallbackModel,
    };
  }

  private resetCircuit(): void {
    this.consecutiveFailures = 0;
    this.circuitOpenedAt = null;
  }

  private recordTransientFailure(): void {
    if (this.circuitFailureThreshold <= 0) return;
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= this.circuitFailureThreshold) {
      this.circuitOpenedAt = this.nowFn();
    }
  }

  /**
   * Gửi một yêu cầu HTTP đơn lẻ với AbortController timeout riêng biệt
   */
  private async fetchWithTimeout(
    url: string,
    requestBody: Record<string, any>
  ): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey, // Header xác thực chuẩn Enterprise Google API
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Sinh câu trả lời từ prompt qua Gemini REST API
   */
  async generate(prompt: string, options?: LlmGenerateOptions): Promise<LlmGenerateResult> {
    if (!this.apiKey) {
      throw new Error(
        'GEMINI_API_KEY chưa được cấu hình. Vui lòng cung cấp qua tham số hoặc biến môi trường.'
      );
    }

    const circuitBeforeCall = this.getCircuitState();
    if (circuitBeforeCall.state === 'OPEN') {
      throw new Error(
        `Gemini Circuit Breaker OPEN: Tạm ngắt gọi API trong ${circuitBeforeCall.remainingCooldownMs}ms để chuyển Extractive Fallback.`
      );
    }

    const url = `${this.apiEndpoint}/${this.modelName}:generateContent?key=${this.apiKey}`;

    const requestBody: Record<string, any> = {
      contents: [
        {
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature: options?.temperature ?? 0.2, // Nhiệt độ thấp để tăng tính tất định, giảm ảo giác
        maxOutputTokens: options?.maxOutputTokens ?? this.defaultMaxOutputTokens,
      },
    };

    if (options?.systemInstruction) {
      requestBody.systemInstruction = {
        parts: [{ text: options.systemInstruction }],
      };
    }

    let response: Response;
    const canFallback = this.modelName !== this.fallbackModel;
    try {
      response = await this.fetchWithTimeout(url, requestBody);

      // Nếu model chính gặp 429 (hết free quota theo model), 503 (quá tải) hoặc 404, tự động chuyển sang fallback model với timeout độc lập
      if (
        !response.ok &&
        (response.status === 429 || response.status === 503 || response.status === 404) &&
        canFallback
      ) {
        console.warn(`[GeminiLlmProvider] Model ${this.modelName} trả về HTTP ${response.status}. Tự động chuyển đổi dự phòng sang ${this.fallbackModel}...`);
        const fallbackUrl = `${this.apiEndpoint}/${this.fallbackModel}:generateContent?key=${this.apiKey}`;
        response = await this.fetchWithTimeout(fallbackUrl, requestBody);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        this.recordTransientFailure();
        throw new Error(`Gemini API Timeout: Quá thời gian chờ phản hồi (${this.timeoutMs}ms)`);
      }
      this.recordTransientFailure();
      throw err;
    }

    if (!response.ok) {
      const errorText = await response.text();
      if (TRANSIENT_HTTP_STATUSES.has(response.status)) {
        this.recordTransientFailure();
      }
      throw new Error(`Gemini API Error (${response.status}): ${errorText}`);
    }

    this.resetCircuit();
    const data = (await response.json()) as any;
    const candidate = data?.candidates?.[0];
    const finishReason: string | undefined = candidate?.finishReason;
    const rawText: string = candidate?.content?.parts?.[0]?.text || '';
    const text =
      finishReason === 'MAX_TOKENS' || rawText.lastIndexOf('[') > rawText.lastIndexOf(']')
        ? sanitizeDanglingBracket(rawText)
        : rawText;
    const tokensUsed = data?.usageMetadata?.totalTokenCount;

    return {
      text,
      tokensUsed,
      finishReason,
    };
  }
}
