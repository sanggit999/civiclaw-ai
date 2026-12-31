import 'dotenv/config';
import { getSupabaseClient } from '../dist/storage/supabase-client.js';
import { DEFAULT_SEARCH_CONFIG, LegalSearchEngine } from '../dist/search/engine.js';
import { HybridLegalRetriever } from '../dist/search/hybrid-retriever.js';
import { SupabaseLegalRepository } from '../dist/storage/supabase-legal-repo.js';
import {
  GroundedRagPipeline,
  createGatewayGapRecorder,
} from '../dist/rag/pipeline.js';
import { ModelRegistry } from '../dist/rag/model-registry.js';
import { withLlmFallback } from '../dist/rag/fallback-llm-provider.js';
import { GeminiEmbeddingProvider } from '../dist/rag/gemini-embedding-provider.js';
import { createEmbeddingSetup } from '../dist/rag/embedding-setup.js';
import { RegexCitationVerifier } from '../dist/rag/citation-verifier.js';
import { ContextualRagPipeline } from '../dist/session/pipeline.js';
import { CivicLawAgent } from '../dist/agent/civic-law-agent.js';
import { SupabaseSessionStore } from '../dist/session/supabase-session-store.js';
import { InMemorySessionStore } from '../dist/session/in-memory-session-store.js';
import { SupabaseUserProfileStore } from '../dist/session/supabase-user-profile-store.js';
import { InMemoryUserProfileStore } from '../dist/session/in-memory-user-profile-store.js';
import { RuleAndLlmQueryCondenser } from '../dist/session/query-condenser.js';
import { SinglePassLlmInputRouter } from '../dist/session/input-router.js';
import { ContractLifecycleManager } from '../dist/contract/contract-lifecycle-manager.js';
import { ContractAuditorAgent } from '../dist/contract/contract-auditor-agent.js';
import { SupabaseContractVersionStore } from '../dist/contract/supabase-version-store.js';
import { InMemoryContractVersionStore } from '../dist/contract/in-memory-version-store.js';
import { createApiGateway } from '../dist/api/gateway-factory.js';
import { CivicLawMcpHandler } from '../dist/mcp/civiclaw-mcp-handler.js';
import { SupabaseContractPolicyProvider } from '../dist/contract/policy-provider.js';
import { buildGatewaySecurityOptionsFromEnv } from '../dist/api/security-middleware.js';
import { loadSearchSettingsFromSupabase } from '../dist/search/config-loader.js';
import { createCacheStoreFromEnv } from '../dist/cache/upstash-redis-cache-store.js';
import { resolveRagCacheConfig } from '../dist/cache/types.js';
import { readAllProcessedChunks } from './upload-chunks-to-supabase.mjs';

async function bootstrap() {
  console.log('🏛️  CivicLaw AI - Đang khởi động Central API Gateway...\n');

  let supabase;
  try {
    supabase = getSupabaseClient(true);
    console.log('✅ Kết nối Supabase Cloud: Sẵn sàng.');
  } catch (err) {
    console.warn(`⚠️ Cảnh báo Supabase: ${err.message}. Sử dụng chế độ In-Memory fallback.`);
  }

  // 1. Nạp kho dữ liệu điều luật & cấu hình động system_configs từ Supabase
  console.log('📚 Đang nạp kho dữ liệu văn bản pháp luật từ Supabase...');
  let chunks = [];
  try {
    chunks = await readAllProcessedChunks();
    console.log(`✅ Đã nạp thành công ${chunks.length} chunks từ data/processed/`);
  } catch (err) {
    console.warn('⚠️ Không tìm thấy file dữ liệu processed. Dùng mảng rỗng.');
  }

  const searchSettings = await loadSearchSettingsFromSupabase(supabase);
  if (searchSettings.loadedKeys.length > 0) {
    console.log(`⚙️  Đã nạp cấu hình động system_configs: ${searchSettings.loadedKeys.join(', ')}`);
  }

  const searchEngine = new LegalSearchEngine(
    chunks,
    undefined,
    searchSettings.config,
    searchSettings.stopWords
  );

  // 2. Thiết lập Session Store
  const sessionStore = supabase
    ? new SupabaseSessionStore(supabase)
    : new InMemorySessionStore();

  // 3. Thiết lập Version Store cho hợp đồng
  const versionStore = supabase
    ? new SupabaseContractVersionStore(supabase)
    : new InMemoryContractVersionStore();

  // 4. Thiết lập RAG Pipeline, Hybrid pgvector Retriever & Contract Auditor Agent (tách model theo vai trò)
  const modelRegistry = new ModelRegistry({
    apiKey: process.env.GEMINI_API_KEY,
  });
  const geminiRouterLlm = modelRegistry.getProvider('ROUTER_REWRITE');
  const geminiSynthesisLlm = modelRegistry.getProvider('RAG_SYNTHESIS');
  // Dự phòng khi Gemini lỗi (spec 041). Auditor không bọc: không gửi hợp đồng cho bên thứ ba
  const routerLlm = withLlmFallback(geminiRouterLlm, 'ROUTER_REWRITE');
  const synthesisLlm = withLlmFallback(geminiSynthesisLlm, 'RAG_SYNTHESIS');
  const hasLlmFallback = routerLlm !== geminiRouterLlm;
  const auditorLlm = modelRegistry.getProvider('CONTRACT_AUDITOR');
  if (searchSettings.llmMaxOutputTokens !== undefined) {
    geminiSynthesisLlm.setDefaultMaxOutputTokens(searchSettings.llmMaxOutputTokens);
  }
  const roleStates = modelRegistry.getAllCircuitStates();

  const sharedCacheConfig = resolveRagCacheConfig();
  const cacheStore = createCacheStoreFromEnv(sharedCacheConfig);
  // EMBEDDING_PROVIDER=ollama: vector tạo trên máy, không gửi cho dịch vụ embedding ngoài (spec 045)
  const embedding = createEmbeddingSetup(
    process.env,
    (modelName, dimensions) =>
      new GeminiEmbeddingProvider({
        apiKey: process.env.GEMINI_API_KEY,
        modelName,
        dimensions,
        cacheStore,
        cacheConfig: sharedCacheConfig,
      })
  );
  const legalRepo = supabase ? new SupabaseLegalRepository(supabase, embedding.matchRpc) : undefined;

  let embeddedChunkCount = 0;
  if (supabase) {
    try {
      const { count } = await supabase
        .from('legal_chunks')
        .select('id', { count: 'exact', head: true })
        .not(embedding.column, 'is', null);
      embeddedChunkCount = count ?? 0;
    } catch (err) {
      console.warn('⚠️ Không thể đếm embedded chunks khi khởi động Gateway:', err?.message || err);
    }
  }

  const retriever = new HybridLegalRetriever(
    searchEngine,
    legalRepo,
    embedding.provider,
    embedding.retrieverConfig
  );
  const gapRecorder = createGatewayGapRecorder(supabase, searchEngine.getGapQueue());
  console.log(
    `🧠 Phân bổ Model theo vai trò: Router=${roleStates.ROUTER_REWRITE.modelName} | Synthesis=${roleStates.RAG_SYNTHESIS.modelName} | Auditor=${roleStates.CONTRACT_AUDITOR.modelName} | Embed=${embedding.modelName} (${embedding.dimensions}d, ${embeddedChunkCount}/${chunks.length} vectors)`
  );
  const citationVerifier = new RegexCitationVerifier();

  const contractAuditor = new ContractAuditorAgent(undefined, {
    searchEngine,
    llmProvider: auditorLlm,
  });
  const lifecycleManager = new ContractLifecycleManager({
    versionStore,
    auditorAgent: contractAuditor,
  });

  const ragPipeline = new GroundedRagPipeline(
    retriever,
    gapRecorder,
    synthesisLlm,
    citationVerifier,
    undefined,
    cacheStore,
    sharedCacheConfig
  );
  const condenser = new RuleAndLlmQueryCondenser(routerLlm);

  // Khởi tạo CivicLawAgent với Router LLM riêng cho Rewrite/Decompose, RAG & ContractAuditor tách riêng model
  const civicLawAgent = new CivicLawAgent(
    {
      enableExploratoryLandscape: true,
      confidenceThreshold:
        searchSettings.config.defaultConfidenceThreshold ??
        DEFAULT_SEARCH_CONFIG.defaultConfidenceThreshold,
    },
    {
      ragPipeline,
      llmProvider: routerLlm,
      synthesisLlmProvider: synthesisLlm,
      searchEngine,
      contractAuditor,
      versionStore,
    }
  );

  const inputRouter = new SinglePassLlmInputRouter(routerLlm);
  const contextualPipeline = new ContextualRagPipeline(
    sessionStore,
    condenser,
    ragPipeline,
    { keepContractTurnsFromLlm: hasLlmFallback },
    civicLawAgent,
    searchSettings.chatPersona,
    inputRouter
  );

  // 5. Khởi tạo CivicLaw Retrieval MCP Handler & Gateway Server (tích hợp Production Security Guard)
  const policyProvider = new SupabaseContractPolicyProvider(supabase);
  const userProfileStore = supabase
    ? new SupabaseUserProfileStore(supabase)
    : new InMemoryUserProfileStore();
  const mcpHandler = new CivicLawMcpHandler({
    searchEngine,
    hybridRetriever: retriever,
    policyProvider,
    gapRecorder,
    sessionStore,
    userProfileStore,
    cacheStore,
    cacheConfig: sharedCacheConfig,
  });

  const port = Number(process.env.PORT) || 3001;
  const security = buildGatewaySecurityOptionsFromEnv(process.env);
  const server = createApiGateway({
    config: { port, corsOrigins: security.corsOrigins, security },
    supabaseClient: supabase,
    ragPipeline: contextualPipeline,
    thresholdTarget: civicLawAgent,
    lifecycleManager,
    versionStore,
    searchEngine,
    hybridRetriever: retriever,
    mcpHandler,
    userProfileStore,
    cacheStore,
    cacheConfig: sharedCacheConfig,
    onConfigReloaded: (settings) => {
      if (settings.llmMaxOutputTokens !== undefined) {
        geminiSynthesisLlm.setDefaultMaxOutputTokens(settings.llmMaxOutputTokens);
      }
      if (settings.chatPersona) {
        contextualPipeline.setDefaultPersona(settings.chatPersona);
      }
    },
    healthOptions: {
      llmConfigured: Boolean(process.env.GEMINI_API_KEY),
      getCircuitState: () => modelRegistry.getCircuitState('RAG_SYNTHESIS'),
      getRoleCircuitStates: () => modelRegistry.getAllCircuitStates(),
      embeddingModel: {
        modelName: embedding.modelName,
        dimensions: embedding.dimensions,
      },
      embeddedChunkCount,
    },
  });

  await server.start();
  const activePort = server.getPort();

  console.log('\n🚀 Central API Gateway đang hoạt động tại:');
  console.log(`   👉 Host:            http://localhost:${activePort}`);
  console.log(`   👉 Health Check:    http://localhost:${activePort}/api/v1/health`);
  console.log(`   👉 Chat REST:       POST http://localhost:${activePort}/api/v1/chat`);
  console.log(`   👉 Chat Streaming:  POST http://localhost:${activePort}/api/v1/chat/stream (SSE)`);
  console.log(`   👉 Contract Audit:  POST http://localhost:${activePort}/api/v1/contracts/audit`);
  console.log(`   👉 Search Law:      POST http://localhost:${activePort}/api/v1/search`);
  console.log(`   👉 MCP Server:      POST http://localhost:${activePort}/mcp`);
  console.log('\nNhấn Ctrl+C để dừng server an toàn.\n');

  const shutdown = async () => {
    console.log('\n🛑 Đang dừng server an toàn...');
    await server.stop();
    console.log('👋 Đã dừng máy chủ thành công.');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('❌ Lỗi khởi động API Gateway:', err);
  process.exit(1);
});
