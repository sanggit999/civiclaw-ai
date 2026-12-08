import { ICacheStore, RagCacheConfig, resolveRagCacheConfig } from './types.js';

interface CacheEntry {
  value: unknown;
  expiresAt: number | null;
}

/**
 * Bộ nhớ đệm LRU nhẹ trên RAM kèm TTL expiration, dùng cho offline/tests và fallback.
 */
export class InMemoryCacheStore implements ICacheStore {
  private store = new Map<string, CacheEntry>();
  private maxEntries: number;

  constructor(config?: RagCacheConfig) {
    this.maxEntries = resolveRagCacheConfig(config).maxInMemoryEntries;
  }

  isReady(): boolean {
    return true;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }

    // Refresh LRU position
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    if (this.maxEntries <= 0) return;

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) {
        this.store.delete(oldest);
      }
    }

    const expiresAt =
      ttlSeconds !== undefined && ttlSeconds > 0
        ? Date.now() + ttlSeconds * 1000
        : null;
    this.store.set(key, { value, expiresAt });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}
