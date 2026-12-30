import { IncomingMessage, ServerResponse } from 'node:http';
import { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_GEMINI_CONFIG, LlmCircuitStatus } from '../../rag/gemini-llm-provider.js';
import { EmbeddingModelConfig, LlmRole } from '../../rag/model-registry.js';
import { sendJson } from '../types.js';

export interface HealthControllerOptions {
  llmConfigured?: boolean;
  llmModel?: string;
  fallbackModel?: string;
  getCircuitState?: () => LlmCircuitStatus;
  getRoleCircuitStates?: () => Partial<Record<LlmRole, LlmCircuitStatus>>;
  embeddingModel?: Pick<EmbeddingModelConfig, 'modelName' | 'dimensions'>;
  chunkCount?: number;
  embeddedChunkCount?: number;
}

/**
 * Controller kiểm tra trạng thái sức khỏe của API Gateway
 * Hỗ trợ ping thời gian thực tới Supabase Cloud và đọc trạng thái model/circuit thực tế.
 */
export class HealthController {
  private startTime: number = Date.now();

  constructor(
    private supabaseClient?: SupabaseClient,
    private options?: HealthControllerOptions
  ) {}

  async handleHealth(_req: IncomingMessage, res: ServerResponse): Promise<void> {
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);

    let dbStatus = 'connected';
    if (this.supabaseClient) {
      try {
        const { error } = await this.supabaseClient.from('legal_domains').select('code').limit(1);
        // Route công khai: chỉ trả trạng thái, chi tiết lỗi ghi log
        if (error) console.error('[HealthController] Database degraded:', error);
        dbStatus = error ? 'degraded' : 'healthy';
      } catch (err: unknown) {
        console.error('[HealthController] Database unreachable:', err);
        dbStatus = 'unreachable';
      }
    }

    const roleStates = this.options?.getRoleCircuitStates?.();
    const circuit = this.options?.getCircuitState?.() ?? roleStates?.RAG_SYNTHESIS;
    const anyRoleOpen = roleStates
      ? Object.values(roleStates).some((status) => status?.state === 'OPEN')
      : false;
    const model =
      circuit?.modelName ||
      this.options?.llmModel ||
      process.env.GEMINI_SYNTHESIS_MODEL ||
      process.env.GEMINI_MODEL ||
      DEFAULT_GEMINI_CONFIG.modelName;
    const fallbackModel =
      circuit?.fallbackModel ||
      this.options?.fallbackModel ||
      process.env.GEMINI_SYNTHESIS_FALLBACK_MODEL ||
      process.env.GEMINI_FALLBACK_MODEL ||
      DEFAULT_GEMINI_CONFIG.fallbackModel;
    const configured =
      this.options?.llmConfigured ??
      Boolean(circuit || this.options?.llmModel || process.env.GEMINI_API_KEY);

    const llmHealthStatus =
      circuit?.state === 'OPEN'
        ? 'circuit_open'
        : anyRoleOpen
          ? 'degraded'
          : configured
            ? 'ready'
            : 'unconfigured';

    sendJson(res, 200, {
      status: 'ok',
      service: 'CivicLaw AI Central API Gateway',
      version: '1.0.0',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
      dependencies: {
        database: dbStatus,
        llm: llmHealthStatus,
      },
      database: {
        connected: dbStatus === 'healthy' || dbStatus === 'connected',
        status: dbStatus,
        ...(this.options?.chunkCount !== undefined ? { chunkCount: this.options.chunkCount } : {}),
        ...(this.options?.embeddedChunkCount !== undefined
          ? { embeddedChunkCount: this.options.embeddedChunkCount }
          : {}),
      },
      llm: {
        configured,
        model,
        fallbackModel,
        ...(circuit
          ? {
              circuitState: circuit.state,
              consecutiveFailures: circuit.consecutiveFailures,
            }
          : {}),
        ...(roleStates ? { roles: roleStates } : {}),
        ...(this.options?.embeddingModel ? { embedding: this.options.embeddingModel } : {}),
      },
    });
  }
}
