import { IncomingMessage, ServerResponse } from 'node:http';
import { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_GEMINI_CONFIG, LlmCircuitStatus } from '../../rag/gemini-llm-provider.js';
import { EmbeddingModelConfig, LlmRole } from '../../rag/model-registry.js';
import { sendJson } from '../types.js';

/** Quá thời gian này coi như không gọi tới được DB; ngắn hơn hạn chờ 5 giây của admin */
const DEFAULT_DB_TIMEOUT_MS = 3000;

type DatabaseStatus = 'healthy' | 'degraded' | 'unreachable' | 'not_configured';

export interface HealthControllerOptions {
  /** Giới hạn thời gian ping DB */
  dbTimeoutMs?: number;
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

  /** Ping DB bằng truy vấn nhỏ nhất. Route công khai nên chỉ trả trạng thái, chi tiết ghi log */
  private async checkDatabase(): Promise<DatabaseStatus> {
    if (!this.supabaseClient) return 'not_configured';

    const timeoutMs = this.options?.dbTimeoutMs ?? DEFAULT_DB_TIMEOUT_MS;
    try {
      const { error, status } = await this.supabaseClient
        .from('legal_domains')
        .select('code')
        .limit(1)
        .retry(false) // thử lại chỉ làm chậm và che mất lỗi thật
        .abortSignal(AbortSignal.timeout(timeoutMs));
      // Phải đúng 200: supabase-js đổi 404 thân rỗng thành 204 không kèm lỗi
      if (!error && status === 200) return 'healthy';
      console.error('[HealthController] Database check failed:', error);
      // supabase-js không ném khi mất mạng hay bị huỷ, mà trả status 0
      return status === 0 ? 'unreachable' : 'degraded';
    } catch (err: unknown) {
      console.error('[HealthController] Database unreachable:', err);
      return 'unreachable';
    }
  }

  async handleHealth(_req: IncomingMessage, res: ServerResponse): Promise<void> {
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);

    const dbStatus = await this.checkDatabase();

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
      // Chỉ theo DB: LLM có dự phòng và đã báo riêng ở dependencies.llm
      status: dbStatus === 'healthy' ? 'ok' : 'degraded',
      service: 'CivicLaw AI Central API Gateway',
      version: '1.0.0',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
      dependencies: {
        database: dbStatus,
        llm: llmHealthStatus,
      },
      database: {
        connected: dbStatus === 'healthy',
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
