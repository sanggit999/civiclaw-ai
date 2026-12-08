import {
  DEFAULT_RAG_CACHE_CONFIG,
  ICacheStore,
  RagCacheConfig,
  UpstashRedisConfig,
  resolveRagCacheConfig,
} from './types.js';
import { InMemoryCacheStore } from './in-memory-cache-store.js';

/**
 * Bộ nhớ đệm Upstash Redis qua HTTP REST API (0 dependency mới, dùng fetch native của Node.js).
 * Mọi lỗi mạng/timeout/HTTP đều Fail-Open (không làm gián đoạn request người dùng).
 */
export class UpstashRedisCacheStore implements ICacheStore {
  private url: string;
  private token: string;
  private timeoutMs: number;
  private fetchFn: typeof fetch;

  constructor(config: UpstashRedisConfig) {
    this.url = (config.url || '').trim().replace(/\/+$/, '');
    this.token = (config.token || '').trim();
    this.timeoutMs = config.timeoutMs ?? DEFAULT_RAG_CACHE_CONFIG.timeoutMs;
    this.fetchFn = config.fetchFn || globalThis.fetch;
  }

  isReady(): boolean {
    return Boolean(this.url && this.token && typeof this.fetchFn === 'function');
  }

  private async executeCommand(command: unknown[]): Promise<unknown | null> {
    if (!this.isReady()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });

      if (!response.ok) {
        console.warn(`[UpstashRedisCacheStore] HTTP ${response.status} (Fail-Open)`);
        return null;
      }

      const data = (await response.json()) as { result?: unknown; error?: string };
      if (data.error) {
        console.warn(`[UpstashRedisCacheStore] Redis error: ${data.error} (Fail-Open)`);
        return null;
      }
      return data.result ?? null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[UpstashRedisCacheStore] Request failed (Fail-Open): ${msg}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async get<T>(key: string): Promise<T | null> {
    const result = await this.executeCommand(['GET', key]);
    if (result === null || result === undefined) return null;
    if (typeof result === 'string') {
      try {
        return JSON.parse(result) as T;
      } catch {
        return result as unknown as T;
      }
    }
    return result as T;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const serialized = JSON.stringify(value);
    if (ttlSeconds !== undefined && ttlSeconds > 0) {
      await this.executeCommand(['SETEX', key, Math.floor(ttlSeconds), serialized]);
    } else {
      await this.executeCommand(['SET', key, serialized]);
    }
  }

  async del(key: string): Promise<void> {
    await this.executeCommand(['DEL', key]);
  }
}

/**
 * Khởi tạo ICacheStore từ biến môi trường (ưu tiên Upstash Redis REST, fallback InMemoryCacheStore).
 */
export function createCacheStoreFromEnv(
  config?: RagCacheConfig,
  env: Record<string, string | undefined> = process.env
): ICacheStore {
  const resolved = resolveRagCacheConfig(config);
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (resolved.enabled && url && token) {
    return new UpstashRedisCacheStore({
      url,
      token,
      timeoutMs: resolved.timeoutMs,
    });
  }

  return new InMemoryCacheStore(resolved);
}
