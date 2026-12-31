import { IncomingMessage, ServerResponse } from 'node:http';
import { SupabaseClient } from '@supabase/supabase-js';
import { isAppClient, timingSafeTokenEqual } from '../security-middleware.js';
import { loadSearchSettingsFromSupabase, SupabaseFromLike } from '../../search/config-loader.js';
import {
  LegalSearchEngine,
  MAX_SEARCH_LIMIT,
  SEARCH_MESSAGES,
  toSafePositiveInt,
} from '../../search/engine.js';
import { HybridLegalRetriever } from '../../search/hybrid-retriever.js';
import { LoadedSearchSettings, SearchMode } from '../../search/types.js';
import { bumpCorpusVersion, RagCacheConfig } from '../../cache/types.js';
import { createGatewayGapRecorder } from '../../rag/pipeline.js';
import { hasPastedClause, isPastedContract } from '../../session/pipeline.js';
import { SupabaseLegalRepository } from '../../storage/supabase-legal-repo.js';
import {
  appMaxQueryLength,
  appQueryTooLongMessage,
  parseJsonBody,
  sendError,
  sendInternalError,
  sendJson,
} from '../types.js';

export interface SearchRequestBody {
  query?: string;
  domain?: string;
  docNumber?: string;
  limit?: number;
  page?: number;
  mode?: SearchMode;
  useSemantic?: boolean;
}

/** Chỉ nói "đã ghi nhận" khi câu hỏi thật sự đã được lưu */
const notFoundMessage = (logged: boolean): string =>
  logged ? SEARCH_MESSAGES.NOT_FOUND_FALLBACK : SEARCH_MESSAGES.NOT_FOUND;

/**
 * Controller xử lý tra cứu điều luật & danh mục lĩnh vực pháp lý
 */
export class SearchController {
  private legalRepo?: SupabaseLegalRepository;
  private configLoaderClient?: SupabaseFromLike;
  private adminSecret?: string;
  private hybridRetriever?: HybridLegalRetriever;
  private onConfigReloaded?: (settings: LoadedSearchSettings) => void;
  private cacheConfig?: Required<RagCacheConfig>;
  private dbClient?: SupabaseClient;

  constructor(
    private searchEngine: LegalSearchEngine,
    supabaseClient?: SupabaseClient | SupabaseFromLike,
    adminSecret?: string,
    hybridRetriever?: HybridLegalRetriever,
    onConfigReloaded?: (settings: LoadedSearchSettings) => void,
    cacheConfig?: Required<RagCacheConfig>
  ) {
    this.configLoaderClient = supabaseClient;
    this.adminSecret = adminSecret ?? process.env.GATEWAY_ADMIN_SECRET;
    this.hybridRetriever = hybridRetriever;
    this.onConfigReloaded = onConfigReloaded;
    this.cacheConfig = cacheConfig;
    if (supabaseClient && typeof (supabaseClient as SupabaseClient).rpc === 'function') {
      this.dbClient = supabaseClient as SupabaseClient;
      this.legalRepo = new SupabaseLegalRepository(this.dbClient);
    }
  }

  /**
   * Đưa câu tra cứu không có căn cứ vào hàng đợi của Admin. Trả true chỉ khi đã lưu.
   * Lỗi ghi không được làm hỏng tra cứu, và log không chứa nội dung câu hỏi.
   */
  private async recordGap(query: string, body: SearchRequestBody): Promise<boolean> {
    // Đang lọc trong một văn bản, hoặc dán hợp đồng: không phải khoảng trống của kho
    if (body.docNumber || isPastedContract(query)) return false;
    try {
      // Cùng bộ ghi với chat: có Supabase thì ghi unresolved_queries, không thì ghi RAM
      const recorder = createGatewayGapRecorder(this.dbClient, this.searchEngine.getGapQueue());
      return Boolean(await recorder.recordQuery(query, body.domain));
    } catch {
      console.warn('[Search] Không ghi được câu hỏi vào hàng đợi khoảng trống');
      return false;
    }
  }

  /**
   * Endpoint: POST /api/v1/search
   * Hỗ trợ cả tra cứu từ khóa, mô tả tranh chấp dài và duyệt kho (Browse Mode khi query rỗng ở mode 'admin')
   */
  async handleSearch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await parseJsonBody<SearchRequestBody>(req);
    if (!body || typeof body !== 'object') {
      sendError(res, 400, 'BAD_REQUEST', 'Payload JSON không hợp lệ.');
      return;
    }

    if (body.query !== undefined && typeof body.query !== 'string') {
      sendError(res, 400, 'BAD_REQUEST', 'Trường "query" phải là chuỗi ký tự.');
      return;
    }
    if (body.domain !== undefined && body.domain !== null && typeof body.domain !== 'string') {
      sendError(res, 400, 'BAD_REQUEST', 'Trường "domain" phải là chuỗi ký tự.');
      return;
    }
    if (body.docNumber !== undefined && body.docNumber !== null && typeof body.docNumber !== 'string') {
      sendError(res, 400, 'BAD_REQUEST', 'Trường "docNumber" phải là chuỗi ký tự.');
      return;
    }
    if (body.mode !== undefined && body.mode !== 'citizen' && body.mode !== 'admin') {
      sendError(res, 400, 'BAD_REQUEST', 'Trường "mode" chỉ chấp nhận "citizen" hoặc "admin".');
      return;
    }

    const queryText = (body.query ?? '').trim();
    // Khách app không được tự nâng quyền sang chế độ quản trị
    const fromApp = isAppClient(req);
    const mode: SearchMode = fromApp ? 'citizen' : body.mode || 'citizen';
    const maxLength = appMaxQueryLength();

    // Chế độ quản trị bỏ qua ngưỡng tin cậy: cần đúng x-admin-token, cùng điều kiện với reload-config
    if (
      mode === 'admin' &&
      this.adminSecret &&
      !timingSafeTokenEqual(req.headers['x-admin-token'], this.adminSecret)
    ) {
      sendError(res, 403, 'FORBIDDEN', 'Chế độ quản trị cần x-admin-token.');
      return;
    }

    if (fromApp && queryText.length > maxLength) {
      sendError(res, 400, 'BAD_REQUEST', appQueryTooLongMessage(maxLength));
      return;
    }

    if (mode !== 'admin' && !queryText) {
      sendError(res, 400, 'BAD_REQUEST', 'Trường "query" không được để trống.');
      return;
    }

    try {
      const shouldUseHybrid =
        Boolean(this.hybridRetriever) &&
        Boolean(queryText) &&
        !body.docNumber &&
        // Đoạn văn bản dán vào chỉ tra theo từ khoá trong gateway, không gửi cho dịch vụ embedding
        !hasPastedClause(queryText) &&
        (mode === 'citizen' || body.useSemantic === true);

      if (shouldUseHybrid && this.hybridRetriever) {
        const cfg = this.searchEngine.getConfig();
        const limit = toSafePositiveInt(body.limit, cfg.defaultLimit, MAX_SEARCH_LIMIT);
        const page = toSafePositiveInt(body.page, 1);
        const fetchLimit = Math.min(MAX_SEARCH_LIMIT, page * limit);
        const threshold = cfg.defaultConfidenceThreshold;

        const hybridOut = await this.hybridRetriever.search(queryText, {
          domain: body.domain,
          limit: fetchLimit,
        });

        if (hybridOut.queryTooShort) {
          sendJson(res, 200, {
            success: true,
            data: {
              isFound: false,
              topScore: 0,
              results: [],
              totalMatches: 0,
              page,
              limit,
              searchMode: 'search',
              retrievalMode: hybridOut.retrievalMode,
              message: SEARCH_MESSAGES.QUERY_TOO_SHORT,
              loggedToKnowledgeGap: false,
            },
          });
          return;
        }

        const isFound =
          mode === 'admin'
            ? hybridOut.results.length > 0
            : hybridOut.topScore >= threshold && hybridOut.results.length > 0;
        const loggedToKnowledgeGap =
          !isFound && mode === 'citizen' && (await this.recordGap(queryText, body));

        const offset = (page - 1) * limit;
        const visibleResults =
          isFound || mode === 'admin' ? hybridOut.results.slice(offset, offset + limit) : [];

        sendJson(res, 200, {
          success: true,
          data: {
            isFound,
            topScore: hybridOut.topScore,
            results: visibleResults,
            totalMatches: isFound || mode === 'admin' ? hybridOut.results.length : 0,
            page,
            limit,
            searchMode: 'search',
            retrievalMode: hybridOut.retrievalMode,
            message: isFound ? SEARCH_MESSAGES.SUCCESS : notFoundMessage(loggedToKnowledgeGap),
            loggedToKnowledgeGap,
          },
        });
        return;
      }

      const result = this.searchEngine.search({
        text: queryText,
        domain: body.domain,
        docNumber: body.docNumber,
        limit: body.limit,
        page: body.page ?? 1,
        mode,
        // Controller tự ghi để câu hỏi tới được DB
        skipGapLogging: true,
      });

      const isGap =
        mode === 'citizen' &&
        !result.isFound &&
        result.searchMode === 'search' &&
        result.message !== SEARCH_MESSAGES.QUERY_TOO_SHORT;

      const loggedToKnowledgeGap = isGap && (await this.recordGap(queryText, body));

      sendJson(res, 200, {
        success: true,
        data: {
          ...result,
          // Engine không biết câu hỏi có được lưu hay không, nên đặt lại thông báo ở đây
          ...(result.message === SEARCH_MESSAGES.NOT_FOUND_FALLBACK
            ? { message: notFoundMessage(loggedToKnowledgeGap) }
            : {}),
          loggedToKnowledgeGap,
        },
      });
    } catch (err: unknown) {
      sendInternalError(res, 'SEARCH_ENGINE_ERROR', err);
    }
  }

  /**
   * Endpoint: GET /api/v1/domains
   * Trả về danh mục lĩnh vực động kèm thống kê số lượng chunk & văn bản thực tế trong kho
   */
  async handleListDomains(_req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      let dbDomains: Awaited<ReturnType<SupabaseLegalRepository['getDomains']>> = [];
      if (this.legalRepo) {
        try {
          dbDomains = await this.legalRepo.getDomains();
        } catch {
          // Fallback an toàn về danh mục tổng hợp từ SearchEngine nếu Supabase tạm gián đoạn
          dbDomains = [];
        }
      }
      const domains = this.searchEngine.getDomainSummary(dbDomains);
      const totalChunks = domains.reduce((sum, item) => sum + item.chunkCount, 0);

      sendJson(res, 200, {
        success: true,
        data: {
          totalChunks,
          domains,
        },
      });
    } catch (err: unknown) {
      sendInternalError(res, 'DOMAINS_FETCH_ERROR', err);
    }
  }

  /**
   * Endpoint: POST /api/v1/search/reload-config
   * Nạp lại stop_words, search_weights, confidence_threshold, min_query_length từ Supabase system_configs
   */
  async handleReloadConfig(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (this.adminSecret && !timingSafeTokenEqual(req.headers['x-admin-token'], this.adminSecret)) {
      sendError(res, 401, 'UNAUTHORIZED', 'Thiếu hoặc sai x-admin-token.');
      return;
    }

    try {
      const loaded = await loadSearchSettingsFromSupabase(this.configLoaderClient);
      if (loaded.loadedKeys.length > 0) {
        this.searchEngine.updateConfig(loaded.config, loaded.stopWords);
        if (this.cacheConfig) {
          bumpCorpusVersion(this.cacheConfig);
        }
        this.onConfigReloaded?.(loaded);
      }

      sendJson(res, 200, {
        success: true,
        data: {
          reloaded: loaded.loadedKeys.length > 0,
          loadedKeys: loaded.loadedKeys,
          config: this.searchEngine.getConfig(),
          stopWordsCount: this.searchEngine.getStopWordsCount(),
          ...(this.cacheConfig ? { cacheCorpusVersion: this.cacheConfig.corpusVersion } : {}),
          ...(loaded.llmMaxOutputTokens !== undefined
            ? { llmMaxOutputTokens: loaded.llmMaxOutputTokens }
            : {}),
        },
      });
    } catch (err: unknown) {
      sendInternalError(res, 'CONFIG_RELOAD_ERROR', err);
    }
  }
}
