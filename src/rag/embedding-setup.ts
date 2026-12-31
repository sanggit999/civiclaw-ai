import { HybridRetrieverConfig } from '../search/hybrid-retriever.js';
import { IEmbeddingProvider } from './gemini-embedding-provider.js';
import { DEFAULT_OLLAMA_EMBEDDING_CONFIG, OllamaEmbeddingProvider } from './ollama-embedding-provider.js';
import { ModelRegistry } from './model-registry.js';

export interface EmbeddingSetup {
  /** undefined: chỉ tra theo từ khoá */
  provider?: IEmbeddingProvider;
  modelName: string;
  dimensions: number;
  column: 'embedding' | 'embedding_local';
  matchRpc: 'match_legal_chunks' | 'match_legal_chunks_local';
  retrieverConfig: HybridRetrieverConfig;
}

/**
 * Ngưỡng tương đồng được coi là đủ căn cứ cho bge-m3. Đo trên specs/045-local-embedding/eval:
 * 0.70 để lọt câu ngoài phạm vi, 0.72 thì không. Đổi model phải đo lại.
 */
const OLLAMA_SEMANTIC_CONFIDENCE_FLOOR = 0.72;

/** Chọn nhà cung cấp embedding theo EMBEDDING_PROVIDER (mặc định gemini) */
export function createEmbeddingSetup(
  env: Record<string, string | undefined>,
  createGemini: (modelName: string, dimensions: number) => IEmbeddingProvider
): EmbeddingSetup {
  const kind = env.EMBEDDING_PROVIDER?.trim().toLowerCase() || 'gemini';

  if (kind === 'ollama') {
    const modelName = env.OLLAMA_EMBEDDING_MODEL?.trim() || DEFAULT_OLLAMA_EMBEDDING_CONFIG.modelName;
    const { dimensions } = DEFAULT_OLLAMA_EMBEDDING_CONFIG;
    return {
      provider: new OllamaEmbeddingProvider({ baseUrl: env.OLLAMA_BASE_URL?.trim(), modelName }),
      modelName,
      dimensions,
      column: 'embedding_local',
      matchRpc: 'match_legal_chunks_local',
      retrieverConfig: { semanticConfidenceFloor: OLLAMA_SEMANTIC_CONFIDENCE_FLOOR },
    };
  }

  // Gõ sai tên nhà cung cấp mà âm thầm dùng Gemini sẽ gửi câu hỏi ra ngoài
  if (kind !== 'gemini') {
    throw new Error(`EMBEDDING_PROVIDER chỉ nhận "gemini" hoặc "ollama", đang là "${kind}".`);
  }

  const { modelName, dimensions } = new ModelRegistry({ apiKey: env.GEMINI_API_KEY }).getEmbeddingConfig();
  return {
    provider: env.GEMINI_API_KEY ? createGemini(modelName, dimensions) : undefined,
    modelName,
    dimensions,
    column: 'embedding',
    matchRpc: 'match_legal_chunks',
    retrieverConfig: {},
  };
}
