export interface ICacheStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  isReady(): boolean;
}

export interface RagCacheConfig {
  enabled?: boolean;
  keyPrefix?: string;
  corpusVersion?: string;
  embeddingTtlSeconds?: number;
  searchTtlSeconds?: number;
  answerTtlSeconds?: number;
  timeoutMs?: number;
  maxInMemoryEntries?: number;
}

export const DEFAULT_RAG_CACHE_CONFIG: Required<RagCacheConfig> = {
  enabled: true,
  keyPrefix: 'civiclaw',
  corpusVersion: 'v1',
  embeddingTtlSeconds: 604800,
  searchTtlSeconds: 86400,
  answerTtlSeconds: 43200,
  timeoutMs: 1500,
  maxInMemoryEntries: 500,
};

export interface UpstashRedisConfig {
  url: string;
  token: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

let reloadVersionSeq = 0;

export function isResolvedRagCacheConfig(
  config?: RagCacheConfig
): config is Required<RagCacheConfig> {
  if (!config) return false;
  return (
    typeof config.enabled === 'boolean' &&
    typeof config.keyPrefix === 'string' &&
    typeof config.corpusVersion === 'string' &&
    typeof config.embeddingTtlSeconds === 'number' &&
    typeof config.searchTtlSeconds === 'number' &&
    typeof config.answerTtlSeconds === 'number' &&
    typeof config.timeoutMs === 'number' &&
    typeof config.maxInMemoryEntries === 'number'
  );
}

export function resolveRagCacheConfig(
  config?: RagCacheConfig
): Required<RagCacheConfig> {
  if (isResolvedRagCacheConfig(config)) {
    return config;
  }
  return {
    ...DEFAULT_RAG_CACHE_CONFIG,
    ...config,
    corpusVersion:
      config?.corpusVersion ||
      process.env.RAG_CACHE_CORPUS_VERSION ||
      DEFAULT_RAG_CACHE_CONFIG.corpusVersion,
  };
}

export function bumpCorpusVersion(config: { corpusVersion: string }): string {
  const base =
    (config.corpusVersion || DEFAULT_RAG_CACHE_CONFIG.corpusVersion).split('-r')[0] ||
    DEFAULT_RAG_CACHE_CONFIG.corpusVersion;
  config.corpusVersion = `${base}-r${Date.now()}-${++reloadVersionSeq}`;
  return config.corpusVersion;
}
