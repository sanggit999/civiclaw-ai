import { GeminiConfig, GeminiLlmProvider, LlmCircuitStatus } from './gemini-llm-provider.js';

export type LlmRole = 'ROUTER_REWRITE' | 'RAG_SYNTHESIS' | 'CONTRACT_AUDITOR';

export interface EmbeddingModelConfig {
  modelName: string;
  dimensions: number;
  apiKeyConfigured: boolean;
}

export interface RoleDefinition {
  envModel: string;
  envFallback: string;
  legacyEnvModel?: string;
  legacyEnvFallback?: string;
  defaultModel: string;
  defaultFallback: string;
  timeoutMs: number;
}

export const DEFAULT_EMBEDDING_CONFIG = {
  envModel: 'GEMINI_EMBEDDING_MODEL',
  envDimensions: 'GEMINI_EMBEDDING_DIMENSIONS',
  defaultModel: 'gemini-embedding-001',
  defaultDimensions: 768,
} as const;

export const DEFAULT_ROLE_DEFINITIONS: Record<LlmRole, RoleDefinition> = {
  ROUTER_REWRITE: {
    envModel: 'GEMINI_ROUTER_MODEL',
    envFallback: 'GEMINI_ROUTER_FALLBACK_MODEL',
    defaultModel: 'gemini-3.5-flash-lite',
    defaultFallback: 'gemini-3.1-flash-lite',
    timeoutMs: 10000,
  },
  RAG_SYNTHESIS: {
    envModel: 'GEMINI_SYNTHESIS_MODEL',
    envFallback: 'GEMINI_SYNTHESIS_FALLBACK_MODEL',
    legacyEnvModel: 'GEMINI_MODEL',
    legacyEnvFallback: 'GEMINI_FALLBACK_MODEL',
    defaultModel: 'gemini-3.8-flash',
    defaultFallback: 'gemini-3.5-flash',
    timeoutMs: 20000,
  },
  CONTRACT_AUDITOR: {
    envModel: 'GEMINI_AUDITOR_MODEL',
    envFallback: 'GEMINI_AUDITOR_FALLBACK_MODEL',
    defaultModel: 'gemini-2.5-pro',
    defaultFallback: 'gemini-3.8-flash',
    timeoutMs: 30000,
  },
};

export interface ModelRegistryOptions {
  apiKey?: string;
  env?: Record<string, string | undefined>;
  roles?: Partial<Record<LlmRole, Partial<GeminiConfig>>>;
  embedding?: {
    modelName?: string;
    dimensions?: number;
  };
  fetchFn?: typeof fetch;
  circuitFailureThreshold?: number;
  circuitCooldownMs?: number;
  nowFn?: () => number;
}

const ALL_LLM_ROLES: LlmRole[] = ['ROUTER_REWRITE', 'RAG_SYNTHESIS', 'CONTRACT_AUDITOR'];

/**
 * Sổ đăng ký và điều phối mô hình theo vai trò chuyên biệt (Role-Based Model Registry).
 * Mỗi vai trò sở hữu một thực thể GeminiLlmProvider và Circuit Breaker độc lập,
 * tránh dùng chung quota và tránh sự cố một vai trò làm ngắt toàn bộ hệ thống.
 */
export class ModelRegistry {
  private providers = new Map<LlmRole, GeminiLlmProvider>();
  private embeddingConfig: EmbeddingModelConfig;

  constructor(options?: ModelRegistryOptions) {
    const env = options?.env ?? process.env;
    const apiKey = options?.apiKey ?? env.GEMINI_API_KEY ?? '';

    for (const role of ALL_LLM_ROLES) {
      const def = DEFAULT_ROLE_DEFINITIONS[role];
      const override = options?.roles?.[role];

      const modelName =
        override?.modelName ||
        env[def.envModel] ||
        (def.legacyEnvModel ? env[def.legacyEnvModel] : undefined) ||
        def.defaultModel;

      const fallbackModel =
        override?.fallbackModel ||
        env[def.envFallback] ||
        (def.legacyEnvFallback ? env[def.legacyEnvFallback] : undefined) ||
        def.defaultFallback;

      this.providers.set(
        role,
        new GeminiLlmProvider({
          apiKey: override?.apiKey ?? apiKey,
          modelName,
          fallbackModel,
          apiEndpoint: override?.apiEndpoint,
          timeoutMs: override?.timeoutMs ?? def.timeoutMs,
          fetchFn: override?.fetchFn ?? options?.fetchFn,
          circuitFailureThreshold:
            override?.circuitFailureThreshold ?? options?.circuitFailureThreshold,
          circuitCooldownMs: override?.circuitCooldownMs ?? options?.circuitCooldownMs,
          nowFn: override?.nowFn ?? options?.nowFn,
        })
      );
    }

    const parsedDim = Number(env[DEFAULT_EMBEDDING_CONFIG.envDimensions]);
    const dimensions =
      options?.embedding?.dimensions ??
      (Number.isFinite(parsedDim) && parsedDim > 0
        ? parsedDim
        : DEFAULT_EMBEDDING_CONFIG.defaultDimensions);

    this.embeddingConfig = {
      modelName:
        options?.embedding?.modelName ||
        env[DEFAULT_EMBEDDING_CONFIG.envModel] ||
        DEFAULT_EMBEDDING_CONFIG.defaultModel,
      dimensions,
      apiKeyConfigured: Boolean(apiKey),
    };
  }

  getProvider(role: LlmRole): GeminiLlmProvider {
    const provider = this.providers.get(role);
    if (!provider) {
      throw new Error(`Chưa đăng ký LLM Provider cho vai trò: ${role}`);
    }
    return provider;
  }

  getCircuitState(role: LlmRole): LlmCircuitStatus {
    return this.getProvider(role).getCircuitState();
  }

  getAllCircuitStates(): Record<LlmRole, LlmCircuitStatus> {
    return {
      ROUTER_REWRITE: this.getCircuitState('ROUTER_REWRITE'),
      RAG_SYNTHESIS: this.getCircuitState('RAG_SYNTHESIS'),
      CONTRACT_AUDITOR: this.getCircuitState('CONTRACT_AUDITOR'),
    };
  }

  getEmbeddingConfig(): EmbeddingModelConfig {
    return { ...this.embeddingConfig };
  }
}
