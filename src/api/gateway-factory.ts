import { SupabaseClient } from '@supabase/supabase-js';
import { ApiGatewayServer } from './gateway-server.js';
import { HttpRouter } from './router.js';
import { HealthController, HealthControllerOptions } from './controllers/health-controller.js';
import { ChatController } from './controllers/chat-controller.js';
import { ContractController } from './controllers/contract-controller.js';
import { SearchController } from './controllers/search-controller.js';
import { McpController } from './controllers/mcp-controller.js';
import { CivicLawMcpHandler } from '../mcp/civiclaw-mcp-handler.js';
import { IContextualRagPipeline } from '../session/pipeline.js';
import { IUserProfileStore } from '../session/types.js';
import { ICacheStore, RagCacheConfig } from '../cache/types.js';
import { ContractLifecycleManager } from '../contract/contract-lifecycle-manager.js';
import { IContractVersionStore } from '../contract/version-types.js';
import { LegalSearchEngine } from '../search/engine.js';
import { HybridLegalRetriever } from '../search/hybrid-retriever.js';
import { LoadedSearchSettings } from '../search/types.js';
import type { CivicLawAgent } from '../agent/civic-law-agent.js';
import { GatewayConfig } from './types.js';

export interface GatewayDependencies {
  config?: Partial<GatewayConfig>;
  supabaseClient?: SupabaseClient;
  ragPipeline?: IContextualRagPipeline;
  lifecycleManager?: ContractLifecycleManager;
  versionStore?: IContractVersionStore;
  searchEngine?: LegalSearchEngine;
  hybridRetriever?: HybridLegalRetriever;
  mcpHandler?: CivicLawMcpHandler;
  userProfileStore?: IUserProfileStore;
  cacheStore?: ICacheStore;
  cacheConfig?: Required<RagCacheConfig>;
  onConfigReloaded?: (settings: LoadedSearchSettings) => void;
  /** Nhận ngưỡng tin cậy mới khi reload-config, để chat dùng ngay */
  thresholdTarget?: Pick<CivicLawAgent, 'setConfidenceThreshold'>;
  healthOptions?: HealthControllerOptions;
}

/**
 * Khởi tạo và thiết lập máy chủ Central API Gateway hoàn chỉnh với đầy đủ các routes
 */
export function createApiGateway(deps?: GatewayDependencies): ApiGatewayServer {
  const router = new HttpRouter(deps?.config);

  // 1. Health Controller
  const chunkCount =
    deps?.healthOptions?.chunkCount ??
    deps?.searchEngine?.getDomainSummary().reduce((sum, d) => sum + d.chunkCount, 0);
  const healthController = new HealthController(deps?.supabaseClient, {
    ...deps?.healthOptions,
    ...(chunkCount !== undefined ? { chunkCount } : {}),
  });
  router.register('GET', '/api/v1/health', (req, res) => healthController.handleHealth(req, res));

  // 2. Chat Controller (nếu có pipeline)
  if (deps?.ragPipeline) {
    const chatController = new ChatController(deps.ragPipeline);
    router.register('POST', '/api/v1/chat', (req, res) => chatController.handleChat(req, res));
    router.register('POST', '/api/v1/chat/stream', (req, res) => chatController.handleChatStream(req, res));
  }

  // 3. Contract Controller (nếu có lifecycle manager)
  if (deps?.lifecycleManager) {
    const contractController = new ContractController(deps.lifecycleManager, deps.versionStore);
    router.register('POST', '/api/v1/contracts/audit', (req, res) => contractController.handleAudit(req, res));
    router.register('GET', '/api/v1/contracts/versions', (req, res) => contractController.handleListVersions(req, res));
    router.register('GET', '/api/v1/contracts/compare', (req, res) =>
      contractController.handleCompareVersions(req, res)
    );
  }

  // 4. Search & Domains Controller (nếu có search engine)
  if (deps?.searchEngine) {
    const searchController = new SearchController(
      deps.searchEngine,
      deps?.supabaseClient,
      undefined,
      deps?.hybridRetriever,
      (settings) => {
        const threshold = settings.config.defaultConfidenceThreshold;
        if (threshold !== undefined) {
          deps.thresholdTarget?.setConfidenceThreshold(threshold);
        }
        deps.onConfigReloaded?.(settings);
      },
      deps?.cacheConfig
    );
    router.register('POST', '/api/v1/search', (req, res) => searchController.handleSearch(req, res));
    router.register('GET', '/api/v1/domains', (req, res) => searchController.handleListDomains(req, res));
    router.register('POST', '/api/v1/search/reload-config', (req, res) =>
      searchController.handleReloadConfig(req, res)
    );
  }

  // 5. CivicLaw Retrieval MCP Server (POST /mcp - bảo vệ bằng x-api-key)
  if (deps?.mcpHandler) {
    const mcpController = new McpController(deps.mcpHandler);
    router.register('POST', '/mcp', (req, res) => mcpController.handleRpc(req, res));
  }

  return new ApiGatewayServer(deps?.config, router);
}
