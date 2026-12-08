import {
  ICacheStore,
  RagCacheConfig,
  resolveRagCacheConfig,
} from '../cache/types.js';
import { buildEmbeddingCacheKey } from '../cache/cache-key.js';

export interface EmbeddingItem {
  text: string;
  title?: string;
}

export interface EmbeddingProviderStats {
  modelName: string;
  dimensions: number;
  cacheSize: number;
  cacheHits: number;
  cacheMisses: number;
  apiCalls: number;
}

export interface IEmbeddingProvider {
  embedQuery(text: string): Promise<number[]>;
  embedDocuments(items: EmbeddingItem[]): Promise<number[][]>;
  getStats?(): EmbeddingProviderStats;
}

export interface GeminiEmbeddingConfig {
  apiKey?: string;
  modelName?: string;
  dimensions?: number;
  apiEndpoint?: string;
  timeoutMs?: number;
  batchSize?: number;
  cacheMaxEntries?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  fetchFn?: typeof fetch;
  cacheStore?: ICacheStore;
  cacheConfig?: RagCacheConfig;
}

export const DEFAULT_EMBEDDING_PROVIDER_CONFIG = {
  modelName: 'gemini-embedding-001',
  dimensions: 768,
  apiEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
  timeoutMs: 15000,
  batchSize: 50,
  cacheMaxEntries: 256,
  maxRetries: 3,
  retryBaseDelayMs: 600,
} as const;

const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);
const MAX_BATCH_SIZE = 100;
const DAILY_QUOTA_COOLDOWN_MS = 300_000;

function isDailyQuotaError(message: string): boolean {
  return /PerDay|requests per day|EmbedContentRequestsPerDay/i.test(message);
}

export function l2Normalize(values: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < values.length; i++) {
    normSq += values[i] * values[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0 || !Number.isFinite(norm)) {
    return [...values];
  }
  return values.map((v) => v / norm);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Nhà cung cấp Embedding Vector 768 chiều qua Google Gemini REST API (`gemini-embedding-001`).
 * Hỗ trợ L2-normalization (chuẩn MRL 768d), query cache chống trùng lặp, timeout và retry backoff.
 */
export class GeminiEmbeddingProvider implements IEmbeddingProvider {
  private apiKey: string;
  private modelName: string;
  private dimensions: number;
  private apiEndpoint: string;
  private timeoutMs: number;
  private batchSize: number;
  private cacheMaxEntries: number;
  private maxRetries: number;
  private retryBaseDelayMs: number;
  private fetchFn: typeof fetch;
  private cacheStore?: ICacheStore;
  private cacheConfig: Required<RagCacheConfig>;
  private queryCache = new Map<string, number[]>();
  private cacheHits = 0;
  private cacheMisses = 0;
  private apiCalls = 0;
  private dailyQuotaBlockedUntil = 0;

  constructor(config?: GeminiEmbeddingConfig) {
    this.apiKey =
      config?.apiKey !== undefined ? config.apiKey : (process.env.GEMINI_API_KEY || '');
    this.modelName =
      config?.modelName ||
      process.env.GEMINI_EMBEDDING_MODEL ||
      DEFAULT_EMBEDDING_PROVIDER_CONFIG.modelName;
    const envDims = Number(process.env.GEMINI_EMBEDDING_DIMENSIONS);
    this.dimensions =
      config?.dimensions ??
      (Number.isFinite(envDims) && envDims > 0
        ? envDims
        : DEFAULT_EMBEDDING_PROVIDER_CONFIG.dimensions);
    this.apiEndpoint = config?.apiEndpoint || DEFAULT_EMBEDDING_PROVIDER_CONFIG.apiEndpoint;
    this.timeoutMs = config?.timeoutMs ?? DEFAULT_EMBEDDING_PROVIDER_CONFIG.timeoutMs;
    this.batchSize = Math.min(
      MAX_BATCH_SIZE,
      Math.max(1, config?.batchSize ?? DEFAULT_EMBEDDING_PROVIDER_CONFIG.batchSize)
    );
    this.cacheMaxEntries =
      config?.cacheMaxEntries ?? DEFAULT_EMBEDDING_PROVIDER_CONFIG.cacheMaxEntries;
    this.maxRetries = config?.maxRetries ?? DEFAULT_EMBEDDING_PROVIDER_CONFIG.maxRetries;
    this.retryBaseDelayMs =
      config?.retryBaseDelayMs ?? DEFAULT_EMBEDDING_PROVIDER_CONFIG.retryBaseDelayMs;
    this.fetchFn = config?.fetchFn || globalThis.fetch;
    this.cacheStore = config?.cacheStore;
    this.cacheConfig = resolveRagCacheConfig(config?.cacheConfig);
  }

  getStats(): EmbeddingProviderStats {
    return {
      modelName: this.modelName,
      dimensions: this.dimensions,
      cacheSize: this.queryCache.size,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      apiCalls: this.apiCalls,
    };
  }

  private assertApiKey(): void {
    if (!this.apiKey) {
      throw new Error('GEMINI_API_KEY chưa được cấu hình cho GeminiEmbeddingProvider.');
    }
  }

  private async postWithRetry(pathSuffix: string, body: unknown): Promise<Record<string, any>> {
    this.assertApiKey();
    if (this.dailyQuotaBlockedUntil > Date.now()) {
      throw new Error(
        'Gemini Embedding Error (429): Đang trong thời gian tạm ngắt do đã chạm giới hạn Free Tier theo ngày.'
      );
    }
    const url = `${this.apiEndpoint}/${this.modelName}:${pathSuffix}`;
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        this.apiCalls++;
        const response = await this.fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (response.ok) {
          return (await response.json()) as Record<string, any>;
        }

        const errText = await response.text();
        lastError = new Error(`Gemini Embedding Error (${response.status}): ${errText}`);
        const dailyExhausted = isDailyQuotaError(errText);
        if (dailyExhausted) {
          this.dailyQuotaBlockedUntil = Date.now() + DAILY_QUOTA_COOLDOWN_MS;
        }
        if (
          !TRANSIENT_HTTP_STATUSES.has(response.status) ||
          dailyExhausted ||
          attempt === this.maxRetries
        ) {
          throw lastError;
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          lastError = new Error(`Gemini Embedding Timeout (${this.timeoutMs}ms)`);
        } else if (err instanceof Error) {
          lastError = err;
        } else {
          lastError = new Error(String(err));
        }

        const dailyExhausted = isDailyQuotaError(lastError.message);
        const isTransientMsg =
          !dailyExhausted && /429|502|503|504|Timeout/i.test(lastError.message);
        if (!isTransientMsg || attempt === this.maxRetries) {
          throw lastError;
        }
      } finally {
        clearTimeout(timer);
      }

      const delay = this.retryBaseDelayMs * Math.pow(2, attempt);
      await sleep(delay);
    }

    throw lastError || new Error('Gemini Embedding failed');
  }

  /**
   * Tạo embedding vector chuẩn hóa L2 cho câu truy vấn công dân (RETRIEVAL_QUERY)
   */
  async embedQuery(text: string): Promise<number[]> {
    const clean = (text || '').trim();
    if (!clean) {
      throw new Error('Nội dung truy vấn embedding không được để trống.');
    }

    const cacheKey = clean.toLowerCase();
    const cached = this.queryCache.get(cacheKey);
    if (cached) {
      this.cacheHits++;
      return [...cached];
    }

    const canUseExternalCache =
      Boolean(this.cacheStore?.isReady()) && this.cacheConfig.enabled;
    const externalCacheKey = canUseExternalCache
      ? buildEmbeddingCacheKey(clean, this.cacheConfig)
      : '';

    if (canUseExternalCache) {
      try {
        const externalCached = await this.cacheStore!.get<number[]>(externalCacheKey);
        if (Array.isArray(externalCached) && externalCached.length === this.dimensions) {
          this.cacheHits++;
          this.queryCache.set(cacheKey, externalCached);
          return [...externalCached];
        }
      } catch (err) {
        console.warn('[GeminiEmbeddingProvider] External cache get failed (Fail-Open):', err);
      }
    }

    this.cacheMisses++;
    const data = await this.postWithRetry('embedContent', {
      model: `models/${this.modelName}`,
      content: { parts: [{ text: clean }] },
      taskType: 'RETRIEVAL_QUERY',
      outputDimensionality: this.dimensions,
    });

    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error('Phản hồi Gemini embedContent thiếu embedding.values hợp lệ.');
    }

    const normalized = l2Normalize(values);
    if (this.cacheMaxEntries > 0) {
      if (this.queryCache.size >= this.cacheMaxEntries) {
        const oldestKey = this.queryCache.keys().next().value;
        if (oldestKey !== undefined) {
          this.queryCache.delete(oldestKey);
        }
      }
      this.queryCache.set(cacheKey, normalized);
    }

    if (canUseExternalCache) {
      try {
        await this.cacheStore!.set(
          externalCacheKey,
          normalized,
          this.cacheConfig.embeddingTtlSeconds
        );
      } catch (err) {
        console.warn('[GeminiEmbeddingProvider] External cache set failed (Fail-Open):', err);
      }
    }

    return [...normalized];
  }

  /**
   * Tạo embedding vector hàng loạt cho văn bản luật (RETRIEVAL_DOCUMENT) qua batchEmbedContents
   */
  async embedDocuments(items: EmbeddingItem[]): Promise<number[][]> {
    if (!items || items.length === 0) return [];

    const results: number[][] = [];
    for (let i = 0; i < items.length; i += this.batchSize) {
      const slice = items.slice(i, i + this.batchSize);
      const requests = slice.map((item) => ({
        model: `models/${this.modelName}`,
        content: { parts: [{ text: item.text }] },
        taskType: 'RETRIEVAL_DOCUMENT',
        outputDimensionality: this.dimensions,
        ...(item.title ? { title: item.title.slice(0, 250) } : {}),
      }));

      const data = await this.postWithRetry('batchEmbedContents', { requests });
      const embeddings = data?.embeddings;
      if (!Array.isArray(embeddings) || embeddings.length !== slice.length) {
        throw new Error(
          `Phản hồi batchEmbedContents không khớp số lượng (${embeddings?.length ?? 0}/${slice.length}).`
        );
      }

      for (const emb of embeddings) {
        if (!Array.isArray(emb?.values) || emb.values.length === 0) {
          throw new Error('Phản hồi batchEmbedContents chứa phần tử thiếu values.');
        }
        results.push(l2Normalize(emb.values));
      }
    }

    return results;
  }
}
