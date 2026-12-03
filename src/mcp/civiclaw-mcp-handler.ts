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
import { normalizeDomain } from '../storage/types.js';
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
              description: 'Mã phiên hội thoại bên ngoài (vd: hermes-telegram) để gom nhóm tin nhắn',
            },
          },
          required: ['answerText', 'chunkIds'],
        },
      },
      {
        name: 'report_legal_gap',
        description:
          'Ghi nhận câu hỏi chưa có căn cứ, phản hồi sai sót hoặc nguồn web tham khảo mới vào hàng đợi knowledge_gaps (PENDING) chờ Admin duyệt. Không sửa trực tiếp kho luật chính thống.',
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
      return toToolResult({
        isFound: items.length > 0 && !res.queryTooShort,
        outOfScope: false,
        retrievalMode: res.retrievalMode || 'hybrid_pgvector',
        topScore: Number(res.topScore.toFixed(4)),
        chunks: items,
      });
    }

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
    return toToolResult({
      isFound: res.isFound,
      outOfScope: false,
      retrievalMode: 'lexical',
      topScore: Number(res.topScore.toFixed(4)),
      message: res.message,
      chunks: items,
    });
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

    let savedSessionId: string | null = null;
    if (this.deps.sessionStore && query) {
      savedSessionId = await this.persistVerifiedTurn(
        externalSessionId,
        query,
        answerText,
        result.verifiedCitations,
        result.isValid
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
    isGrounded: boolean
  ): Promise<string | null> {
    if (!this.deps.sessionStore) return null;
    try {
      let dbSessionId = this.externalSessionMap.get(externalSessionKey);
      if (dbSessionId) {
        const existing = await this.deps.sessionStore.getSession(dbSessionId);
        if (!existing) dbSessionId = undefined;
      }
      if (!dbSessionId) {
        const title = `[Hermes] ${query.slice(0, 72)}`;
        const created = await this.deps.sessionStore.createSession(title, 'hermes-mcp');
        dbSessionId = created.id;
        if (this.externalSessionMap.size >= 500) {
          const oldest = this.externalSessionMap.keys().next().value;
          if (oldest) this.externalSessionMap.delete(oldest);
        }
        this.externalSessionMap.set(externalSessionKey, dbSessionId);
      }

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

    if (this.deps.gapRecorder) {
      const saved = (await this.deps.gapRecorder.recordQuery(recordedText, domainGuess)) as
        | { id?: string }
        | null;
      return toToolResult({
        recorded: true,
        status: 'PENDING',
        storageTarget: 'knowledge_gaps',
        domainGuess,
        gapId: saved?.id || null,
        message:
          'Đã ghi nhận đề xuất/khoảng trống tri thức vào hàng đợi Admin (/gaps) để kiểm duyệt, không ghi đè dữ liệu luật chính thống.',
      });
    }

    const localGap = this.deps.searchEngine.getGapQueue().logQuery(recordedText);
    return toToolResult({
      recorded: Boolean(localGap),
      status: 'PENDING',
      storageTarget: 'in_memory_gap_queue',
      domainGuess,
      gapId: localGap?.id || null,
    });
  }
}
