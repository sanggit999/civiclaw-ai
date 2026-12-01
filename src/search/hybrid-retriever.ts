import { LegalChunk, LegalDomain } from '../ingestion/types.js';
import { IEmbeddingProvider } from '../rag/gemini-embedding-provider.js';
import { ILegalRetriever } from '../rag/types.js';
import {
  LegalSearchEngine,
  MAX_SEARCH_LIMIT,
  SEARCH_MESSAGES,
  toSafePositiveInt,
} from './engine.js';

const CALIBRATED_PASS_BASE = 0.66;
const CALIBRATED_PASS_SPAN = 0.3;
const CALIBRATED_SUB_BASE = 0.35;
const CALIBRATED_SUB_SPAN = 0.27;
const MIN_FLOOR_DELTA = 0.01;
const RRF_TIE_EPSILON = 1e-9;

export interface IVectorLegalSearcher {
  search(
    queryText: string,
    options?: {
      limit?: number;
      domain?: string;
      embedding?: number[] | null;
    }
  ): Promise<{ chunk: LegalChunk; similarity: number }[]>;
}

export interface HybridRetrieverConfig {
  rrfK?: number;
  lexicalWeight?: number;
  vectorWeight?: number;
  minSemanticSimilarity?: number;
  semanticConfidenceFloor?: number;
  consensusBonus?: number;
  candidateMultiplier?: number;
  skipVectorWhenLexicalAtOrAbove?: number;
}

export const DEFAULT_HYBRID_RETRIEVER_CONFIG: Required<HybridRetrieverConfig> = {
  rrfK: 60,
  lexicalWeight: 1.0,
  vectorWeight: 1.0,
  minSemanticSimilarity: 0.58,
  semanticConfidenceFloor: 0.7,
  consensusBonus: 0.04,
  candidateMultiplier: 2,
  skipVectorWhenLexicalAtOrAbove: 1.0,
};

interface FusedEntry {
  chunk: LegalChunk;
  lexicalScore: number;
  vectorSimilarity: number;
  rrfScore: number;
  calibratedScore: number;
}

/**
 * Calibrates raw cosine similarity from pgvector into [0..1] aligned with
 * GroundedRagPipeline's 0.65 confidence gate so genuine semantic matches pass
 * while weak out-of-scope similarities remain safely below 0.65.
 */
function calibrateSemanticSimilarity(
  similarity: number,
  minSim: number,
  floor: number
): number {
  if (similarity < minSim) return 0;
  if (similarity >= floor) {
    const ratio = Math.min(1, (similarity - floor) / Math.max(MIN_FLOOR_DELTA, 1 - floor));
    return Number((CALIBRATED_PASS_BASE + ratio * CALIBRATED_PASS_SPAN).toFixed(2));
  }
  const subRatio = (similarity - minSim) / Math.max(MIN_FLOOR_DELTA, floor - minSim);
  return Number((CALIBRATED_SUB_BASE + subRatio * CALIBRATED_SUB_SPAN).toFixed(2));
}

/**
 * Bộ truy xuất lai Hybrid RRF (Reciprocal Rank Fusion):
 * Kết hợp song song Lexical Search (Auto-IDF + Bigram + Citation Booster)
 * và Semantic Vector Search (Supabase pgvector HNSW 768d).
 * Tự động hạ cấp mượt mà sang Lexical khi offline hoặc Embedding API lỗi.
 */
export class HybridLegalRetriever implements ILegalRetriever {
  private config: Required<HybridRetrieverConfig>;

  constructor(
    private searchEngine: LegalSearchEngine,
    private vectorSearcher?: IVectorLegalSearcher,
    private embeddingProvider?: IEmbeddingProvider,
    customConfig?: HybridRetrieverConfig
  ) {
    this.config = {
      ...DEFAULT_HYBRID_RETRIEVER_CONFIG,
      ...(customConfig || {}),
    };
  }

  async search(
    queryText: string,
    options?: { domain?: string; limit?: number }
  ): Promise<{
    topScore: number;
    results: { chunk: LegalChunk; score: number }[];
    retrievalMode?: 'hybrid_pgvector' | 'lexical_fallback';
    queryTooShort?: boolean;
  }> {
    const engineDefaultLimit = this.searchEngine.getConfig().defaultLimit;
    const limit = toSafePositiveInt(options?.limit, engineDefaultLimit, MAX_SEARCH_LIMIT);
    const candidateLimit = Math.max(limit, limit * this.config.candidateMultiplier);

    // 1. Nhánh Lexical in-memory (luôn chạy nhanh < 5ms)
    const lexicalRes = this.searchEngine.search({
      text: queryText,
      domain: options?.domain as LegalDomain | undefined,
      limit: candidateLimit,
      skipGapLogging: true,
    });

    if (lexicalRes.message === SEARCH_MESSAGES.QUERY_TOO_SHORT) {
      return {
        topScore: lexicalRes.topScore,
        results: lexicalRes.results.slice(0, limit),
        retrievalMode: 'lexical_fallback',
        queryTooShort: true,
      };
    }

    const canRunSemantic =
      Boolean(this.vectorSearcher && this.embeddingProvider) &&
      lexicalRes.topScore < this.config.skipVectorWhenLexicalAtOrAbove;

    if (!canRunSemantic) {
      return {
        topScore: lexicalRes.topScore,
        results: lexicalRes.results.slice(0, limit),
        retrievalMode: 'lexical_fallback',
      };
    }

    // 2. Nhánh Semantic Vector (pgvector HNSW) kèm Graceful Fallback
    let semanticHits: { chunk: LegalChunk; similarity: number }[] = [];
    try {
      const embedding = await this.embeddingProvider!.embedQuery(queryText);
      const rawVectorHits = await this.vectorSearcher!.search(queryText, {
        domain: options?.domain,
        limit: candidateLimit,
        embedding,
      });
      semanticHits = rawVectorHits.filter(
        (item) => Number(item.similarity) >= this.config.minSemanticSimilarity
      );
    } catch (err) {
      console.warn('[HybridLegalRetriever] Semantic branch degraded, fallback về Lexical:', err);
      return {
        topScore: lexicalRes.topScore,
        results: lexicalRes.results.slice(0, limit),
        retrievalMode: 'lexical_fallback',
      };
    }

    if (semanticHits.length === 0) {
      return {
        topScore: lexicalRes.topScore,
        results: lexicalRes.results.slice(0, limit),
        retrievalMode: 'lexical_fallback',
      };
    }

    // 3. Hợp nhất bằng Reciprocal Rank Fusion (RRF) & hiệu chuẩn Confidence
    const entries = new Map<string, FusedEntry>();

    lexicalRes.results.forEach((item, index) => {
      const id = item.chunk.id;
      const rrf = this.config.lexicalWeight / (this.config.rrfK + index + 1);
      entries.set(id, {
        chunk: item.chunk,
        lexicalScore: item.score,
        vectorSimilarity: 0,
        rrfScore: rrf,
        calibratedScore: item.score,
      });
    });

    semanticHits.forEach((item, index) => {
      const id = item.chunk.id;
      const rrf = this.config.vectorWeight / (this.config.rrfK + index + 1);
      const semCalibrated = calibrateSemanticSimilarity(
        item.similarity,
        this.config.minSemanticSimilarity,
        this.config.semanticConfidenceFloor
      );

      const existing = entries.get(id);
      if (existing) {
        existing.vectorSimilarity = item.similarity;
        existing.rrfScore += rrf;
        const base = Math.max(existing.lexicalScore, semCalibrated);
        const hasStrongBranch =
          existing.lexicalScore >= CALIBRATED_PASS_BASE ||
          item.similarity >= this.config.semanticConfidenceFloor;
        const bonus = hasStrongBranch ? this.config.consensusBonus : 0;
        existing.calibratedScore = Math.min(1, Math.round((base + bonus) * 100) / 100);
      } else {
        entries.set(id, {
          chunk: item.chunk,
          lexicalScore: 0,
          vectorSimilarity: item.similarity,
          rrfScore: rrf,
          calibratedScore: semCalibrated,
        });
      }
    });

    const ranked = Array.from(entries.values())
      .sort((a, b) => {
        if (Math.abs(b.rrfScore - a.rrfScore) > RRF_TIE_EPSILON) {
          return b.rrfScore - a.rrfScore;
        }
        return b.calibratedScore - a.calibratedScore;
      })
      .slice(0, limit)
      .map((entry) => ({
        chunk: entry.chunk,
        score: entry.calibratedScore,
      }));

    const topScore =
      ranked.length > 0
        ? Math.max(lexicalRes.topScore, ...ranked.map((r) => r.score))
        : 0;

    return {
      topScore: Math.round(topScore * 100) / 100,
      results: ranked,
      retrievalMode: 'hybrid_pgvector',
    };
  }
}
