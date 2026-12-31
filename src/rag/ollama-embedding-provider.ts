import { EmbeddingItem, IEmbeddingProvider } from './gemini-embedding-provider.js';

export interface OllamaEmbeddingConfig {
  baseUrl?: string;
  modelName?: string;
  dimensions?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export const DEFAULT_OLLAMA_EMBEDDING_CONFIG = {
  baseUrl: 'http://localhost:11434',
  modelName: 'bge-m3',
  dimensions: 1024,
  /** Lần gọi đầu phải nạp model vào GPU */
  timeoutMs: 30_000,
  /** Giữ model trong bộ nhớ giữa các câu hỏi */
  keepAlive: '30m',
};

/** Tạo vector bằng Ollama chạy trên máy: văn bản không rời khỏi máy (spec 045) */
export class OllamaEmbeddingProvider implements IEmbeddingProvider {
  private baseUrl: string;
  private modelName: string;
  private dimensions: number;
  private timeoutMs: number;
  private fetchFn: typeof fetch;

  constructor(config: OllamaEmbeddingConfig = {}) {
    const defaults = DEFAULT_OLLAMA_EMBEDDING_CONFIG;
    this.baseUrl = (config.baseUrl || defaults.baseUrl).replace(/\/+$/, '');
    this.modelName = config.modelName || defaults.modelName;
    this.dimensions = config.dimensions ?? defaults.dimensions;
    this.timeoutMs = config.timeoutMs ?? defaults.timeoutMs;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async embedQuery(text: string): Promise<number[]> {
    return (await this.embed([text]))[0];
  }

  async embedDocuments(items: EmbeddingItem[]): Promise<number[][]> {
    return this.embed(items.map((item) => item.text));
  }

  private async embed(input: string[]): Promise<number[][]> {
    const res = await this.fetchFn(`${this.baseUrl}/api/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.modelName,
        input,
        keep_alive: DEFAULT_OLLAMA_EMBEDDING_CONFIG.keepAlive,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`Ollama embedding lỗi HTTP ${res.status}`);

    const { embeddings } = (await res.json()) as { embeddings?: number[][] };
    if (
      !embeddings ||
      embeddings.length !== input.length ||
      embeddings.some((vector) => vector.length !== this.dimensions)
    ) {
      throw new Error(`Ollama trả vector không đúng ${this.dimensions} chiều (model ${this.modelName})`);
    }
    return embeddings;
  }
}
