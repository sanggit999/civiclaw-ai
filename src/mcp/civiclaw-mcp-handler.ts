import { LegalChunk, LegalDomain } from '../ingestion/types.js';
import { RegexCitationVerifier } from '../rag/citation-verifier.js';
import { GroundedCitation } from '../rag/types.js';
import {
  getAllDomainLandscapes,
  getDomainLandscape,
  isOutOfScopeDomain,
} from '../agent/domain-landscape.js';
import { ContractCategory } from '../contract/types.js';
import { guessDomain } from '../search/gap-queue.js';
import { SEARCH_MESSAGES } from '../search/engine.js';
import { normalizeDomain } from '../storage/types.js';
import { createGapRecorderFromQueue } from '../rag/pipeline.js';
import {
  normalizeExternalUserId,
  normalizeUserChannel,
  resolveUserProfileConfig,
  sanitizeAndAppendNote,
  sanitizeAndMergeFacts,
} from '../session/in-memory-user-profile-store.js';
import { resolveRagCacheConfig } from '../cache/types.js';
import { buildSearchCacheKey } from '../cache/cache-key.js';
import {
  CivicLawMcpDependencies,
  DEFAULT_MCP_SEARCH_LIMIT,
  JsonRpcRequest,
  JsonRpcResponse,
  MAX_MCP_SEARCH_LIMIT,
  MCP_PROTOCOL_VERSION,
  McpToolCallResult,
  McpToolDefinition,
} from './types.js';

const VALID_CONTRACT_CATEGORIES = new Set<ContractCategory>([
  'labor',
  'rental',
  'civil_loan',
  'general_civil',
]);

function clampLimit(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_MCP_SEARCH_LIMIT;
  return Math.min(Math.floor(num), MAX_MCP_SEARCH_LIMIT);
}

function toToolResult(payload: Record<string, unknown>, isError = false): McpToolCallResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * CivicLaw Retrieval MCP Handler (0 Gemini LLM calls)
 * Tái sử dụng 100% các helper kiểm chứng & truy xuất sẵn có của CivicLaw AI
 * để cấp dữ liệu pháp lý chuẩn cho Agent bên ngoài (như Hermes Agent trên WSL2).
 */
export class CivicLawMcpHandler {
  private citationVerifier = new RegexCitationVerifier();
  private externalSessionMap = new Map<string, string>();
  private serverName: string;
  private serverVersion: string;

  constructor(private deps: CivicLawMcpDependencies) {
    this.serverName = deps.serverName || 'civiclaw-retrieval-mcp';
    this.serverVersion = deps.serverVersion || '1.0.0';
  }

  getToolDefinitions(): McpToolDefinition[] {
    return [
      {
        name: 'search_legal_db',
        description:
          'Tra cứu điều khoản pháp luật Việt Nam từ kho 8.666 chunks (7 văn bản / 6 lĩnh vực, 0 tốn Gemini LLM). Tự động kiểm tra ngoài phạm vi (Out-of-Scope) và trả về nguyên văn điều luật kèm fullReference.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Câu hỏi hoặc từ khóa pháp lý cần tra cứu' },
            domain: {
              type: 'string',
              description: 'Tùy chọn lọc lĩnh vực: TRAFFIC, LABOR, INSURANCE, HOUSING, CIVIL, LAND',
            },
            limit: { type: 'number', description: 'Số lượng đoạn luật tối đa (1-10, mặc định 5)' },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_domain_overview',
        description:
          'Lấy bản đồ tổng quan 6 lĩnh vực pháp luật (7 văn bản chính thống) hoặc chi tiết một lĩnh vực cụ thể.',
        inputSchema: {
          type: 'object',
          properties: {
            domain: {
              type: 'string',
              description: 'Tên hoặc mã lĩnh vực (để trống để lấy toàn bộ 6 lĩnh vực)',
            },
          },
        },
      },
      {
        name: 'get_contract_audit_rules',
        description:
          'Lấy bộ quy tắc, ngưỡng giới hạn và điều khoản cấm/bắt buộc từ system_configs để tự rà soát hợp đồng.',
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              description: 'Loại hợp đồng: labor, rental, civil_loan, general_civil',
            },
          },
          required: ['category'],
        },
      },
      {
        name: 'verify_legal_citations',
        description:
          'Kiểm chứng chéo các trích dẫn điều luật trong câu trả lời nháp với nguồn từ search_legal_db (thuần Regex, 0 tốn LLM, chống bịa điều luật) và tự động đồng bộ lịch sử chat lên chat_sessions/chat_messages khi truyền kèm query.',
        inputSchema: {
          type: 'object',
          properties: {
            answerText: { type: 'string', description: 'Nội dung câu trả lời nháp cần kiểm chứng' },
            chunkIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Danh sách chunkId đã nhận từ search_legal_db',
            },
            query: {
              type: 'string',
              description: 'Câu hỏi gốc của người dùng (truyền vào để đồng bộ vào chat_sessions/chat_messages)',
            },
            sessionId: {
              type: 'string',
              description: 'Mã phiên hội thoại bên ngoài (vd: tg:1001:main) để gom nhóm tin nhắn',
            },
            telegramId: {
              type: 'string',
              description: 'Mã định danh người dùng Telegram để gắn phiên bền vững theo từng cá nhân',
            },
          },
          required: ['answerText', 'chunkIds'],
        },
      },
      {
        name: 'report_legal_gap',
        description:
          'Ghi nhận câu hỏi chưa có căn cứ, phản hồi sai sót hoặc nguồn web tham khảo mới vào hàng đợi unresolved_queries (unreviewed) chờ Admin duyệt. Không sửa trực tiếp kho luật chính thống.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Câu hỏi hoặc vấn đề pháp lý bị thiếu/cần cập nhật' },
            userFeedback: { type: 'string', description: 'Góp ý hoặc mô tả bổ sung từ người dùng' },
            suggestedSourceUrl: { type: 'string', description: 'URL văn bản/nguồn tham khảo tìm được trên web' },
            domain: { type: 'string', description: 'Mã lĩnh vực dự đoán (tùy chọn)' },
          },
          required: ['query'],
        },
      },
      {
        name: 'get_user_profile',
        description:
          'Lấy hồ sơ và bộ nhớ bối cảnh pháp lý dài hạn của đúng người dùng theo telegramId (cô lập tuyệt đối giữa các người dùng, 0 tốn Gemini LLM).',
        inputSchema: {
          type: 'object',
          properties: {
            telegramId: {
              type: 'string',
              description: 'Mã định danh người dùng Telegram (bắt buộc, không dùng chung giữa các user)',
            },
            channel: {
              type: 'string',
              description: 'Kênh giao tiếp: telegram (mặc định), web, api',
            },
          },
          required: ['telegramId'],
        },
      },
      {
        name: 'update_user_profile',
        description:
          'Cập nhật hoặc gộp có kiểm soát bối cảnh pháp lý dài hạn (preferredDomain, profileFacts, note) cho đúng người dùng theo telegramId (0 tốn Gemini LLM).',
        inputSchema: {
          type: 'object',
          properties: {
            telegramId: {
              type: 'string',
              description: 'Mã định danh người dùng Telegram (bắt buộc)',
            },
            channel: {
              type: 'string',
              description: 'Kênh giao tiếp: telegram (mặc định), web, api',
            },
            displayName: { type: 'string', description: 'Tên hiển thị của công dân (tùy chọn)' },
            preferredDomain: {
              type: 'string',
              description: 'Lĩnh vực pháp lý quan tâm gần đây: TRAFFIC, LABOR, SOCIAL_INSURANCE, HOUSING, CIVIL, LAND',
            },
            profileFacts: {
              type: 'object',
              description: 'Các thông tin bối cảnh dạng key-value (shallow merge)',
            },
            note: {
              type: 'string',
              description: 'Ghi chú ngắn về vấn đề pháp lý hiện tại',
            },
            replaceFacts: {
              type: 'boolean',
              description: 'Nếu true sẽ thay thế toàn bộ profileFacts cũ bằng dữ liệu mới',
            },
            clearFacts: {
              type: 'boolean',
              description: 'Nếu true sẽ xóa toàn bộ profileFacts cũ',
            },
          },
          required: ['telegramId'],
        },
      },
    ];
  }

  async handleJsonRpc(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    if (!req || typeof req.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: req?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC request' },
      };
    }

    // Notifications (không có id) không trả JSON-RPC result
    if (req.method === 'notifications/initialized' || req.id === undefined) {
      return null;
    }

    const id = req.id ?? null;

    if (req.method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: {
            name: this.serverName,
            version: this.serverVersion,
          },
        },
      };
    }

    if (req.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: this.getToolDefinitions() },
      };
    }

    if (req.method === 'tools/call') {
      const params = req.params || {};
      const toolName = typeof params.name === 'string' ? params.name : '';
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Record<string, unknown>)
          : {};

      const result = await this.callTool(toolName, args);
      return { jsonrpc: '2.0', id, result };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResult> {
    switch (name) {
      case 'search_legal_db':
        return this.handleSearchLegalDb(args);
      case 'get_domain_overview':
        return this.handleGetDomainOverview(args);
      case 'get_contract_audit_rules':
        return this.handleGetContractAuditRules(args);
      case 'verify_legal_citations':
        return this.handleVerifyLegalCitations(args);
      case 'report_legal_gap':
        return this.handleReportLegalGap(args);
      case 'get_user_profile':
        return this.handleGetUserProfile(args);
      case 'update_user_profile':
        return this.handleUpdateUserProfile(args);
      default:
        return toToolResult({ error: `Unknown tool: ${name}` }, true);
    }
  }

  private async handleSearchLegalDb(args: Record<string, unknown>): Promise<McpToolCallResult> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) {
      return toToolResult({ error: 'Tham số query không được để trống.' }, true);
    }

    const oos = isOutOfScopeDomain(query);
    if (oos.isOutOfScope) {
      return toToolResult({
        isFound: false,
        outOfScope: true,
        detectedTopic: oos.detectedTopic,
        message:
          `Chủ đề '${oos.detectedTopic || 'này'}' nằm ngoài phạm vi 7 văn bản luật hiện có của CivicLaw AI. Hãy thông báo trung thực cho người dùng và có thể gọi report_legal_gap để ghi nhận nhu cầu bổ sung.`,
        chunks: [],
      });
    }

    const limit = clampLimit(args.limit);
    const domain =
      typeof args.domain === 'string' && args.domain.trim()
        ? (args.domain.trim().toUpperCase() as LegalDomain)
        : undefined;

    const cacheCfg = resolveRagCacheConfig(this.deps.cacheConfig);
    const canUseCache = Boolean(this.deps.cacheStore?.isReady()) && cacheCfg.enabled;
    const cacheKey = canUseCache
      ? buildSearchCacheKey(query, domain, limit, cacheCfg)
      : '';

    if (canUseCache) {
      try {
        const cached = await this.deps.cacheStore!.get<Record<string, unknown>>(cacheKey);
        if (cached) {
          return toToolResult({ ...cached, fromCache: true });
        }
      } catch (err) {
        console.warn('[CivicLawMcpHandler] Search cache get failed (Fail-Open):', err);
      }
    }

    let payload: Record<string, unknown>;
    let itemCount = 0;

    if (this.deps.hybridRetriever) {
      const res = await this.deps.hybridRetriever.search(query, { domain, limit });
      const items = res.results.slice(0, limit).map((r) => ({
        chunkId: r.chunk.id,
        docNumber: r.chunk.docNumber,
        domain: r.chunk.domain,
        article: r.chunk.article,
        fullReference: r.chunk.fullReference,
        content: r.chunk.content,
        score: Number(r.score.toFixed(4)),
      }));
      // Cùng ngưỡng với tra cứu REST: dưới ngưỡng thì không đưa đoạn luật cho agent trích dẫn
      const threshold = this.deps.searchEngine.getConfig().defaultConfidenceThreshold;
      const isFound = items.length > 0 && !res.queryTooShort && res.topScore >= threshold;
      itemCount = isFound ? items.length : 0;
      payload = {
        isFound,
        outOfScope: false,
        retrievalMode: res.retrievalMode || 'hybrid_pgvector',
        topScore: Number(res.topScore.toFixed(4)),
        ...(isFound ? {} : { message: SEARCH_MESSAGES.NOT_FOUND }),
        chunks: isFound ? items : [],
      };
    } else {
      const res = this.deps.searchEngine.search({
        text: query,
        domain,
        limit,
        skipGapLogging: true,
      });
      const items = res.results.slice(0, limit).map((r) => ({
        chunkId: r.chunk.id,
        docNumber: r.chunk.docNumber,
        domain: r.chunk.domain,
        article: r.chunk.article,
        fullReference: r.chunk.fullReference,
        content: r.chunk.content,
        score: Number(r.score.toFixed(4)),
      }));
      itemCount = items.length;
      payload = {
        isFound: res.isFound,
        outOfScope: false,
        retrievalMode: 'lexical',
        topScore: Number(res.topScore.toFixed(4)),
        // Công cụ này không ghi hàng đợi, nên không được nói là đã ghi nhận
        message:
          res.message === SEARCH_MESSAGES.NOT_FOUND_FALLBACK ? SEARCH_MESSAGES.NOT_FOUND : res.message,
        chunks: items,
      };
    }

    if (canUseCache && itemCount > 0) {
      try {
        await this.deps.cacheStore!.set(cacheKey, payload, cacheCfg.searchTtlSeconds);
      } catch (err) {
        console.warn('[CivicLawMcpHandler] Search cache set failed (Fail-Open):', err);
      }
    }

    return toToolResult(payload);
  }

  private async handleGetDomainOverview(args: Record<string, unknown>): Promise<McpToolCallResult> {
    const rawDomain = typeof args.domain === 'string' ? args.domain.trim() : '';
    if (rawDomain) {
      const landscape = getDomainLandscape(rawDomain);
      if (!landscape) {
        return toToolResult({ error: `Không tìm thấy lĩnh vực: ${rawDomain}` }, true);
      }
      return toToolResult({ domain: landscape });
    }
    const allDomains = getAllDomainLandscapes();
    const domainList = Object.values(allDomains);
    const totalLaws = new Set(
      domainList.flatMap((d) => (d.documents || []).map((doc) => doc.docNumber))
    ).size;
    return toToolResult({
      totalDomains: domainList.length,
      totalLaws,
      domains: allDomains,
    });
  }

  private async handleGetContractAuditRules(
    args: Record<string, unknown>
  ): Promise<McpToolCallResult> {
    const rawCat =
      typeof args.category === 'string' ? (args.category.trim().toLowerCase() as ContractCategory) : null;
    if (!rawCat || !VALID_CONTRACT_CATEGORIES.has(rawCat)) {
      return toToolResult(
        {
          error:
            'category không hợp lệ. Chỉ hỗ trợ: labor, rental, civil_loan, general_civil.',
        },
        true
      );
    }
    const policy = await this.deps.policyProvider.getPolicy(rawCat);
    return toToolResult({ policy });
  }

  private async handleVerifyLegalCitations(
    args: Record<string, unknown>
  ): Promise<McpToolCallResult> {
    const answerText = typeof args.answerText === 'string' ? args.answerText : '';
    const chunkIds = Array.isArray(args.chunkIds)
      ? args.chunkIds.filter((id): id is string => typeof id === 'string')
      : [];

    const contextChunks: LegalChunk[] = this.deps.searchEngine.getChunksByIds(chunkIds);

    if (contextChunks.length === 0) {
      return toToolResult(
        {
          isValid: false,
          error: 'Không tìm thấy chunk nào khớp chunkIds cung cấp để đối soát.',
          verifiedCitations: [],
          unverifiedCitations: [],
        },
        true
      );
    }

    const result = this.citationVerifier.verify(answerText, contextChunks);
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const externalSessionId =
      typeof args.sessionId === 'string' && args.sessionId.trim()
        ? args.sessionId.trim()
        : 'hermes-mcp-default';

    let externalUserId: string | undefined;
    const rawUserId = args.telegramId ?? args.userId;
    if (rawUserId !== undefined && rawUserId !== null && String(rawUserId).trim() !== '') {
      try {
        externalUserId = normalizeExternalUserId(rawUserId, this.deps.userProfileConfig);
      } catch (err) {
        return toToolResult(
          { error: err instanceof Error ? err.message : 'telegramId không hợp lệ.' },
          true
        );
      }
    }

    let savedSessionId: string | null = null;
    if (this.deps.sessionStore && query) {
      savedSessionId = await this.persistVerifiedTurn(
        externalSessionId,
        query,
        answerText,
        result.verifiedCitations,
        result.isValid,
        externalUserId
      );
    }

    return toToolResult({
      isValid: result.isValid,
      verifiedCitations: result.verifiedCitations,
      unverifiedCitations: result.unverifiedCitations,
      ...(savedSessionId ? { sessionId: savedSessionId, persistedToSessions: true } : {}),
    });
  }

  private async persistVerifiedTurn(
    externalSessionKey: string,
    query: string,
    answerText: string,
    citations: GroundedCitation[],
    isGrounded: boolean,
    externalUserId?: string
  ): Promise<string | null> {
    if (!this.deps.sessionStore) return null;
    try {
      const mapKey = externalUserId
        ? `${externalUserId}:${externalSessionKey}`
        : externalSessionKey;
      let dbSessionId = this.externalSessionMap.get(mapKey);
      if (dbSessionId) {
        const existing = await this.deps.sessionStore.getSession(dbSessionId);
        if (!existing) dbSessionId = undefined;
      }
      if (!dbSessionId && externalUserId && this.deps.sessionStore.findSessionByExternalKey) {
        const recovered = await this.deps.sessionStore.findSessionByExternalKey(
          externalUserId,
          externalSessionKey
        );
        if (recovered) {
          dbSessionId = recovered.id;
        }
      }
      if (!dbSessionId) {
        const title = `[Hermes] ${query.slice(0, 72)}`;
        const created = await this.deps.sessionStore.createSession(
          title,
          undefined,
          externalUserId
            ? { externalUserId, externalSessionKey }
            : undefined
        );
        dbSessionId = created.id;
      }
      if (this.externalSessionMap.size >= 500) {
        const oldest = this.externalSessionMap.keys().next().value;
        if (oldest) this.externalSessionMap.delete(oldest);
      }
      this.externalSessionMap.set(mapKey, dbSessionId);

      await this.deps.sessionStore.appendMessage({
        sessionId: dbSessionId,
        role: 'user',
        content: query,
      });
      await this.deps.sessionStore.appendMessage({
        sessionId: dbSessionId,
        role: 'assistant',
        content: answerText,
        citations,
        isGrounded,
      });
      return dbSessionId;
    } catch (err) {
      console.warn('[CivicLawMcpHandler] Không thể lưu lịch sử phiên MCP:', err);
      return null;
    }
  }

  private async handleReportLegalGap(args: Record<string, unknown>): Promise<McpToolCallResult> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (query.length < 3) {
      return toToolResult({ error: 'query phải có ít nhất 3 ký tự.' }, true);
    }

    const userFeedback =
      typeof args.userFeedback === 'string' ? args.userFeedback.trim() : '';
    const suggestedSourceUrl =
      typeof args.suggestedSourceUrl === 'string' ? args.suggestedSourceUrl.trim() : '';
    const rawDomain = typeof args.domain === 'string' ? args.domain.trim() : '';
    const domainGuess = rawDomain
      ? normalizeDomain(rawDomain)
      : guessDomain(query);

    const summaryParts = [query];
    if (userFeedback) summaryParts.push(`[Góp ý: ${userFeedback}]`);
    if (suggestedSourceUrl) summaryParts.push(`[Nguồn web: ${suggestedSourceUrl}]`);
    const recordedText = summaryParts.join(' ');

    const recorder =
      this.deps.gapRecorder ?? createGapRecorderFromQueue(this.deps.searchEngine.getGapQueue());
    const saved = (await recorder.recordQuery(recordedText, domainGuess)) as
      | { id?: string; status?: string }
      | null;

    if (!saved) {
      return toToolResult(
        {
          recorded: false,
          storageTarget: recorder.storageTarget,
          error: 'Không lưu được đề xuất vào hàng đợi. Vui lòng thử lại sau.',
        },
        true
      );
    }

    return toToolResult({
      recorded: true,
      status: saved.status,
      storageTarget: recorder.storageTarget,
      domainGuess,
      gapId: saved.id ?? null,
      message:
        'Đã ghi nhận đề xuất/khoảng trống tri thức vào hàng đợi chờ kiểm duyệt, không ghi đè dữ liệu luật chính thống.',
    });
  }

  private async handleGetUserProfile(args: Record<string, unknown>): Promise<McpToolCallResult> {
    if (!this.deps.userProfileStore) {
      return toToolResult(
        { error: 'userProfileStore chưa được cấu hình trên CivicLawMcpHandler.' },
        true
      );
    }

    try {
      const cfg = resolveUserProfileConfig(this.deps.userProfileConfig);
      const externalUserId = normalizeExternalUserId(args.telegramId ?? args.userId, cfg);
      const channel = normalizeUserChannel(args.channel, cfg);

      const profile = await this.deps.userProfileStore.getProfile(externalUserId, channel);
      if (!profile) {
        return toToolResult({
          found: false,
          channel,
          externalUserId,
        });
      }

      let recentSessionTitle: string | undefined;
      if (profile.lastSessionId && this.deps.sessionStore) {
        const session = await this.deps.sessionStore.getSession(profile.lastSessionId);
        if (session) {
          recentSessionTitle = session.title;
        }
      }

      return toToolResult({
        found: true,
        profile,
        ...(recentSessionTitle ? { recentSessionTitle } : {}),
      });
    } catch (err) {
      return toToolResult(
        { error: err instanceof Error ? err.message : 'Không thể đọc hồ sơ người dùng.' },
        true
      );
    }
  }

  private async handleUpdateUserProfile(args: Record<string, unknown>): Promise<McpToolCallResult> {
    if (!this.deps.userProfileStore) {
      return toToolResult(
        { error: 'userProfileStore chưa được cấu hình trên CivicLawMcpHandler.' },
        true
      );
    }

    try {
      const cfg = resolveUserProfileConfig(this.deps.userProfileConfig);
      const externalUserId = normalizeExternalUserId(args.telegramId ?? args.userId, cfg);
      const channel = normalizeUserChannel(args.channel, cfg);

      const displayName =
        typeof args.displayName === 'string' && args.displayName.trim()
          ? args.displayName.trim()
          : undefined;

      let preferredDomain: string | undefined;
      if (typeof args.preferredDomain === 'string' && args.preferredDomain.trim()) {
        const normalized = normalizeDomain(args.preferredDomain);
        preferredDomain = normalized === 'OTHER' ? args.preferredDomain.trim() : normalized;
      }

      // Kiểm tra hợp lệ đầu vào theo UserProfileConfig trước khi gọi store
      const sanitizedFacts =
        args.profileFacts !== undefined
          ? sanitizeAndMergeFacts({}, args.profileFacts, {}, cfg)
          : undefined;
      if (args.note !== undefined) {
        sanitizeAndAppendNote([], args.note, cfg);
      }

      const profile = await this.deps.userProfileStore.upsertProfile({
        channel,
        externalUserId,
        displayName,
        preferredDomain,
        profileFacts: sanitizedFacts,
        note: typeof args.note === 'string' ? args.note : undefined,
        replaceFacts: args.replaceFacts === true,
        clearFacts: args.clearFacts === true,
      });

      return toToolResult({
        updated: true,
        profile,
      });
    } catch (err) {
      return toToolResult(
        { error: err instanceof Error ? err.message : 'Không thể cập nhật hồ sơ người dùng.' },
        true
      );
    }
  }
}
