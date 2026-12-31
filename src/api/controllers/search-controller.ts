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
      this.legalRepo = new SupabaseLegalRepository(supabaseClient as SupabaseClient);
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
        let loggedToKnowledgeGap = false;
        if (!isFound && mode === 'citizen') {
          this.searchEngine.getGapQueue().logQuery(queryText);
          loggedToKnowledgeGap = true;
        }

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
            message: isFound ? SEARCH_MESSAGES.SUCCESS : SEARCH_MESSAGES.NOT_FOUND_FALLBACK,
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
        skipGapLogging: mode === 'admin',
      });

      sendJson(res, 200, {
        success: true,
        data: result,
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
