import { createHash } from 'node:crypto';
import { RagCacheConfig, resolveRagCacheConfig } from './types.js';

export function normalizeCacheQuery(text: string): string {
  return (text || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function hashQuery(text: string): string {
  return createHash('sha256').update(normalizeCacheQuery(text)).digest('hex');
}

export function buildEmbeddingCacheKey(
  query: string,
  config?: RagCacheConfig
): string {
  const cfg = resolveRagCacheConfig(config);
  return `${cfg.keyPrefix}:embed:${cfg.corpusVersion}:${hashQuery(query)}`;
}

export function buildSearchCacheKey(
  query: string,
  domain: string | undefined,
  limit: number,
  config?: RagCacheConfig
): string {
  const cfg = resolveRagCacheConfig(config);
  const normDomain = (domain || 'ALL').trim().toUpperCase() || 'ALL';
  return `${cfg.keyPrefix}:search:${cfg.corpusVersion}:${normDomain}:${limit}:${hashQuery(query)}`;
}

export function buildRagAnswerCacheKey(
  query: string,
  domain: string | undefined,
  config?: RagCacheConfig
): string {
  const cfg = resolveRagCacheConfig(config);
  const normDomain = (domain || 'ALL').trim().toUpperCase() || 'ALL';
  return `${cfg.keyPrefix}:rag:${cfg.corpusVersion}:${normDomain}:${hashQuery(query)}`;
}
