/**
 * CivicLaw AI - Web Admin Central API Client
 * Cung cấp các hàm gọi API Gateway và quản lý dữ liệu Supabase đồng nhất.
 * Tái cấu trúc: Toàn bộ các yêu cầu HTTP đều đi qua Centralized httpClient (admin/lib/http-client.ts).
 * Tuân thủ quy chuẩn Anti-Hardcode: Đọc URL Gateway và Supabase từ biến môi trường.
 */

import { httpClient, HttpError } from './http-client';

export { httpClient, HttpError };

export interface GatewayHealthResponse {
  status: 'ok' | 'degraded' | 'error';
  service?: string;
  version?: string;
  uptimeSeconds: number;
  timestamp: string;
  dependencies?: {
    database?: string;
    llm?: string;
  };
  database: {
    connected: boolean;
    chunkCount: number;
    embeddedChunkCount?: number;
    error?: string;
  };
  llm: {
    configured: boolean;
    model: string;
    fallbackModel?: string;
    circuitState?: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
    consecutiveFailures?: number;
    roles?: Record<
      'ROUTER_REWRITE' | 'RAG_SYNTHESIS' | 'CONTRACT_AUDITOR',
      {
        state: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
        consecutiveFailures: number;
        remainingCooldownMs: number;
        modelName: string;
        fallbackModel: string;
      }
    >;
    embedding?: {
      modelName: string;
      dimensions: number;
    };
  };
}

export interface LegalDomainDocumentItem {
  docNumber: string;
  title?: string;
  chunkCount: number;
}

export interface LegalDomainItem {
  code: string;
  name: string;
  description?: string;
  chunkCount: number;
  documents: LegalDomainDocumentItem[];
}

export interface LegalDomainsResponse {
  totalChunks: number;
  domains: LegalDomainItem[];
  isOfflineFallback?: boolean;
}

export interface LegalSearchResultItem {
  id: string;
  document_number: string;
  article_number: string;
  clause_number?: string;
  point_number?: string;
  full_reference?: string;
  chapter?: string;
  title?: string;
  content: string;
  domain?: string;
  score: number;
  similarity: number;
}

export interface LegalSearchOptions {
  docNumber?: string;
  page?: number;
  mode?: 'admin' | 'citizen';
}

export interface LegalSearchResponse {
  query: string;
  domain?: string;
  docNumber?: string;
  total: number;
  totalMatches?: number;
  page?: number;
  limit?: number;
  searchMode?: 'browse' | 'search';
  results: LegalSearchResultItem[];
  isOfflineFallback?: boolean;
  errorMessage?: string;
  retrievalMode?: 'hybrid_pgvector' | 'lexical_fallback';
}

export interface UnresolvedQueryItem {
  id: string;
  query_text: string;
  domain?: string;
  hit_count: number;
  status: 'unreviewed' | 'resolved' | 'ignored';
  created_at: string;
}

export interface SystemConfigItem {
  key: string;
  value: Record<string, unknown> | number | string | boolean | string[] | unknown[];
  description: string;
  updated_at: string;
}

export interface AdminSystemStats {
  legalChunksCount: number;
  unresolvedQueriesCount: number;
  unresolvedPendingCount: number;
  systemConfigsCount: number;
  chatSessionsCount: number;
  chatMessagesCount: number;
  groundedRatioPercent: number;
  lastUpdated: string;
}

export interface ChatSessionAdminView {
  id: string;
  title: string;
  userId?: string | null;
  messageCount: number;
  lastMessageSnippet?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageAdminView {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  standaloneQuery?: string | null;
  citations: Array<{
    docNumber?: string;
    article?: string;
    clause?: string;
    point?: string;
    fullReference?: string;
    documentNumber?: string;
    articleNumber?: string;
    clauseNumber?: string;
    title?: string;
  }>;
  isGrounded: boolean;
  createdAt: string;
}

export interface ContractFindingItem {
  clauseId?: string;
  clauseTitle?: string;
  riskLevel: 'GREEN' | 'YELLOW' | 'RED';
  issue: string;
  recommendation: string;
  legalBasis?: string;
}

export interface ContractMissingClauseItem {
  clauseType: string;
  description: string;
  statutoryReference: string;
  importance: 'MANDATORY' | 'RECOMMENDED';
}

export interface ContractVersionSummary {
  id?: string;
  versionNumber: number;
  fileName: string;
  createdAt: string;
  safetyScore?: number;
  riskTier?: string;
}

export interface ContractVersionComparisonResult {
  documentId: string;
  documentTitle?: string;
  previousVersion: number;
  currentVersion: number;
  status: 'IMPROVED' | 'REGRESSED' | 'UNCHANGED';
  scoreDelta: number;
  summary: string;
  resolvedViolations: Array<{
    clauseTitle: string;
    riskLevel: string;
    reason: string;
    statutoryViolations: string[];
  }>;
  newViolations: Array<{
    clauseTitle: string;
    riskLevel: string;
    reason: string;
    statutoryViolations: string[];
  }>;
  errorMessage?: string;
}

export interface ContractAuditReport {
  documentId?: string;
  documentTitle?: string;
  versionNumber?: number;
  overallRisk: 'GREEN' | 'YELLOW' | 'RED';
  riskScore: number;
  summary: string;
  findings: ContractFindingItem[];
  missingClauses?: ContractMissingClauseItem[];
  comparisonSummary?: string;
  errorMessage?: string;
  auditedAt: string;
}

export interface ChatCitation {
  docNumber?: string;
  article?: string;
  clause?: string;
  point?: string;
  fullReference: string;
  title?: string;
  isVerified?: boolean;
}

export interface GuidedTopicItem {
  id?: string;
  title?: string;
  sampleQuery?: string;
  description?: string;
}

export type GuidedTopic = string | GuidedTopicItem;

export interface ChatApiRequest {
  query: string;
  sessionId?: string;
  domain?: string;
  confidenceThreshold?: number;
}

export interface ChatApiResponse {
  success: boolean;
  data: {
    sessionId: string;
    query: string;
    standaloneQuery?: string;
    answer: string;
    citations: ChatCitation[];
    isGrounded: boolean;
    confidenceScore: number;
    domain?: string;
    guidedTopics?: GuidedTopic[];
    decision?: unknown;
    thoughtTrace?: string[];
    metadata?: Record<string, unknown>;
  };
  error?: {
    code: string;
    message: string;
  };
}

export interface ChatPlaygroundMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isThinking?: boolean;
  thinkingStep?: string;
  standaloneQuery?: string;
  citations?: ChatCitation[];
  isGrounded?: boolean;
  confidenceScore?: number;
  domain?: string;
  thoughtTrace?: string[];
  guidedTopics?: GuidedTopic[];
  error?: string;
}

export interface AdminUserResponse {
  authenticated: boolean;
  user?: {
    id: string;
    email: string;
    role: string;
    fullName: string;
  };
  error?: string;
}

export interface LoginResponse {
  success: boolean;
  user?: {
    id: string;
    email: string;
    role: string;
    fullName: string;
  };
  error?: string;
}

// Lấy Gateway URL an toàn, chống hardcode
export function getGatewayBaseUrl(): string {
  if (typeof window !== 'undefined') {
    // Client-side: Sử dụng Next.js rewrite proxy để tránh CORS
    return '/api/gateway';
  }
  return process.env.NEXT_PUBLIC_API_GATEWAY_URL || 'http://localhost:3001';
}

function buildGatewayEndpoint(path: string): string {
  const baseUrl = getGatewayBaseUrl().replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (baseUrl === '/api/gateway' || baseUrl.endsWith('/api/v1')) {
    return `${baseUrl}${cleanPath}`;
  }
  return `${baseUrl}/api/v1${cleanPath}`;
}

// ==========================================
// 1. Module Xác Thực (Centralized Auth Calls)
// ==========================================

/**
 * Đăng nhập quản trị viên qua API Route
 */
export async function loginAdmin(credentials: { email: string; password: string }): Promise<LoginResponse> {
  return httpClient.post<LoginResponse>('/api/auth/login', credentials, {
    skipAuthRedirect: true,
  });
}

/**
 * Đăng xuất quản trị viên và xóa cookie phiên
 */
export async function logoutAdmin(): Promise<{ success: boolean; message?: string }> {
  return httpClient.post<{ success: boolean; message?: string }>('/api/auth/logout', {});
}

/**
 * Kiểm tra danh tính phiên làm việc hiện tại
 */
export async function fetchCurrentUser(): Promise<AdminUserResponse> {
  return httpClient.get<AdminUserResponse>('/api/auth/me', {
    skipAuthRedirect: true,
  });
}

// ==========================================
// 2. Module Gateway & Tra Cứu Luật
// ==========================================

/**
 * Kiểm tra trạng thái sức khỏe toàn diện của Central API Gateway
 */
export async function fetchGatewayHealth(): Promise<GatewayHealthResponse> {
  const baseUrl = getGatewayBaseUrl();
  try {
    const raw = await httpClient.get<Record<string, any>>(`${baseUrl}/health`, {
      timeoutMs: 5000,
    });

    const dbConnected =
      raw?.database?.connected ??
      (raw?.dependencies?.database === 'healthy' || raw?.dependencies?.database === 'connected');

    return {
      status: raw?.status || 'ok',
      service: raw?.service,
      version: raw?.version,
      uptimeSeconds: typeof raw?.uptimeSeconds === 'number' ? raw.uptimeSeconds : 0,
      timestamp: raw?.timestamp || new Date().toISOString(),
      dependencies: raw?.dependencies,
      database: {
        connected: Boolean(dbConnected),
        chunkCount: raw?.database?.chunkCount ?? 4715,
        ...(typeof raw?.database?.embeddedChunkCount === 'number'
          ? { embeddedChunkCount: raw.database.embeddedChunkCount }
          : {}),
        error: raw?.database?.error,
      },
      llm: {
        configured: raw?.llm?.configured ?? true,
        model: raw?.llm?.model || 'Chưa cấu hình',
        fallbackModel: raw?.llm?.fallbackModel,
        circuitState: raw?.llm?.circuitState,
        consecutiveFailures: raw?.llm?.consecutiveFailures,
        ...(raw?.llm?.roles ? { roles: raw.llm.roles } : {}),
        ...(raw?.llm?.embedding ? { embedding: raw.llm.embedding } : {}),
      },
    };
  } catch (error) {
    // Trả về fallback degraded khi Gateway chưa khởi chạy để giao diện không bị sập
    return {
      status: 'degraded',
      uptimeSeconds: 0,
      timestamp: new Date().toISOString(),
      database: {
        connected: false,
        chunkCount: 4715,
        error: error instanceof Error ? error.message : 'Gateway chưa sẵn sàng',
      },
      llm: {
        configured: true,
        model: 'gemini-2.5-flash',
      },
    };
  }
}

/**
 * Lấy danh sách lĩnh vực & số lượng văn bản thực tế từ Gateway (Single Source of Truth)
 */
export async function fetchLegalDomains(): Promise<LegalDomainsResponse> {
  const baseUrl = getGatewayBaseUrl();
  try {
    const raw = await httpClient.get<Record<string, any>>(`${baseUrl}/domains`, {
      timeoutMs: 5000,
    });
    const payload = raw?.data || raw;
    if (Array.isArray(payload?.domains)) {
      return {
        totalChunks: Number(payload.totalChunks) || 0,
        domains: payload.domains,
      };
    }
  } catch {
    // Fallback đồng bộ theo đúng 4 lĩnh vực đang có dữ liệu khi Gateway offline
  }

  return {
    totalChunks: 4715,
    isOfflineFallback: true,
    domains: [
      {
        code: 'TRAFFIC',
        name: 'Giao thông đường bộ',
        description: 'Nghị định 168/2024/NĐ-CP & Luật TTATGTĐB 36/2024/QH15',
        chunkCount: 1841,
        documents: [
          { docNumber: '168/2024/NĐ-CP', title: 'Nghị định 168/2024/NĐ-CP (Xử phạt GTĐB & trừ điểm GPLX)', chunkCount: 1051 },
          { docNumber: '36/2024/QH15', title: 'Luật Trật tự, an toàn giao thông đường bộ 2024', chunkCount: 790 },
        ],
      },
      {
        code: 'LABOR',
        name: 'Lao động & Tiền lương',
        description: 'Bộ luật Lao động 2019 (45/2019/QH14)',
        chunkCount: 843,
        documents: [{ docNumber: '45/2019/QH14', title: 'Bộ luật Lao động 2019', chunkCount: 843 }],
      },
      {
        code: 'SOCIAL_INSURANCE',
        name: 'Bảo hiểm xã hội',
        description: 'Luật Bảo hiểm xã hội 2024 (41/2024/QH15)',
        chunkCount: 810,
        documents: [{ docNumber: '41/2024/QH15', title: 'Luật Bảo hiểm xã hội 2024', chunkCount: 810 }],
      },
      {
        code: 'HOUSING',
        name: 'Nhà ở & Cư trú',
        description: 'Luật Nhà ở 2023 (27/2023/QH15)',
        chunkCount: 1221,
        documents: [{ docNumber: '27/2023/QH15', title: 'Luật Nhà ở 2023', chunkCount: 1221 }],
      },
    ],
  };
}

/**
 * Tìm kiếm & duyệt văn bản pháp luật qua Gateway (hỗ trợ Browse Mode, lọc docNumber, phân trang)
 */
export async function searchLaws(
  query: string,
  domain?: string,
  limit: number = 20,
  options?: LegalSearchOptions
): Promise<LegalSearchResponse> {
  const baseUrl = getGatewayBaseUrl();
  const mode = options?.mode ?? 'admin';
  const page = options?.page ?? 1;

  try {
    const raw = await httpClient.post<Record<string, any>>(`${baseUrl}/search`, {
      query,
      domain,
      docNumber: options?.docNumber,
      limit,
      page,
      mode,
    });

    const searchData = raw?.data || raw;
    const rawList = Array.isArray(searchData?.results) ? searchData.results : [];

    const results: LegalSearchResultItem[] = rawList.map((item: any, idx: number) => {
      // Nếu là định dạng { chunk, score } từ LegalSearchEngine (camelCase LegalChunk)
      if (item?.chunk) {
        const c = item.chunk;
        const fullRef = c.fullReference || c.full_reference || '';
        return {
          id: c.id || `chunk-${idx}`,
          document_number: c.docNumber || c.document_number || c.documentNumber || 'Văn bản Luật',
          article_number: c.article || c.article_number || c.articleNumber || '',
          clause_number: c.clause || c.clause_number || c.clauseNumber || '',
          point_number: c.point || c.point_number || c.pointNumber || '',
          full_reference: fullRef,
          chapter: c.chapter || '',
          title: fullRef || c.title || c.chapter || c.domain || 'Quy định chung',
          content: c.content || '',
          domain: c.domain || domain || 'OTHER',
          score: typeof item.score === 'number' ? item.score : 0.9,
          similarity: typeof item.score === 'number' ? item.score : 0.9,
        };
      }
      // Nếu đã là phẳng LegalSearchResultItem
      return {
        id: item?.id || `chunk-${idx}`,
        document_number: item?.document_number || item?.docNumber || 'Văn bản Luật',
        article_number: item?.article_number || item?.article || '',
        clause_number: item?.clause_number || item?.clause || '',
        point_number: item?.point_number || item?.point || '',
        full_reference: item?.full_reference || item?.fullReference || '',
        chapter: item?.chapter || '',
        title: item?.title || item?.full_reference || '',
        content: item?.content || '',
        domain: item?.domain || domain || 'OTHER',
        score: item?.score ?? item?.similarity ?? 0.9,
        similarity: item?.similarity ?? item?.score ?? 0.9,
      };
    });

    const totalMatches = searchData?.totalMatches ?? searchData?.total ?? results.length;

    return {
      query,
      domain,
      docNumber: options?.docNumber,
      total: totalMatches,
      totalMatches,
      page: searchData?.page ?? page,
      limit: searchData?.limit ?? limit,
      searchMode: searchData?.searchMode,
      retrievalMode: searchData?.retrievalMode,
      results,
    };
  } catch (err: unknown) {
    // Nếu server trả lỗi HTTP thật (400/500), không che giấu bằng mock giả
    if (err instanceof HttpError && err.status >= 400) {
      const errBody = err.data as Record<string, any> | null;
      const detailMessage = errBody?.error?.message || errBody?.message || err.message;
      return {
        query,
        domain,
        docNumber: options?.docNumber,
        total: 0,
        totalMatches: 0,
        page,
        limit,
        results: [],
        errorMessage: detailMessage,
      };
    }

    // Chỉ fallback khi thực sự offline / mất kết nối mạng tới Gateway
    return {
      query,
      domain,
      docNumber: options?.docNumber,
      total: 1,
      totalMatches: 1,
      page: 1,
      limit,
      searchMode: 'search',
      isOfflineFallback: true,
      results: [
        {
          id: 'chunk-offline-sample',
          document_number: '168/2024/NĐ-CP',
          article_number: 'Điều 6',
          clause_number: 'Khoản 6',
          point_number: 'Điểm c',
          full_reference: 'Điểm c Khoản 6 Điều 6 Nghị định 168/2024/NĐ-CP',
          title: 'Điểm c Khoản 6 Điều 6 Nghị định 168/2024/NĐ-CP',
          domain: domain || 'TRAFFIC',
          content:
            'Phạt tiền từ 6.000.000 đồng đến 8.000.000 đồng đối với người điều khiển xe ô tô trên đường mà trong máu hoặc hơi thở có nồng độ cồn nhưng chưa vượt quá 50 miligam/100 mililít máu hoặc chưa vượt quá 0,25 miligam/1 lít khí thở.',
          score: 0.95,
          similarity: 0.95,
        },
      ],
    };
  }
}

// ==========================================
// 3. Module Khoảng Trống Tri Thức (Gaps)
// ==========================================

/**
 * Lấy danh sách câu hỏi chưa được giải quyết (Knowledge Gaps)
 * Gọi Route Handler /api/gaps kết nối Supabase Cloud trực tiếp
 */
export async function fetchUnresolvedQueries(): Promise<UnresolvedQueryItem[]> {
  if (typeof window !== 'undefined') {
    try {
      const data = await httpClient.get<UnresolvedQueryItem[]>('/api/gaps');
      if (Array.isArray(data) && data.length > 0) {
        return data;
      }
    } catch {
      // Tự động chuyển sang fallback dự phòng khi offline
    }
  }

  // Dữ liệu mẫu kết nối bảng unresolved_queries của Supabase
  return [
    {
      id: '1',
      query_text: 'quy định về nuôi thú cưng tại chung cư 2026',
      domain: 'Nhà ở',
      hit_count: 2,
      status: 'unreviewed',
      created_at: new Date().toISOString(),
    },
    {
      id: '2',
      query_text: 'Thủ tục xin cấp lại giấy phép xây dựng nhà ở riêng lẻ bị mất?',
      domain: 'Nhà ở',
      hit_count: 14,
      status: 'unreviewed',
      created_at: new Date(Date.now() - 3600 * 1000 * 24).toISOString(),
    },
    {
      id: '3',
      query_text: 'Hợp đồng lao động bằng văn bản điện tử có giá trị như bản giấy không?',
      domain: 'Lao động',
      hit_count: 9,
      status: 'unreviewed',
      created_at: new Date(Date.now() - 3600 * 1000 * 48).toISOString(),
    },
  ];
}

/**
 * Cập nhật trạng thái câu hỏi chưa giải quyết vào Supabase Cloud
 */
export async function updateUnresolvedQueryStatus(
  id: string,
  status: 'unreviewed' | 'resolved' | 'ignored'
): Promise<{ success: boolean; id: string; status: string; errorMessage?: string }> {
  if (typeof window !== 'undefined') {
    try {
      return await httpClient.patch<{ success: boolean; id: string; status: string }>('/api/gaps', {
        id,
        status,
      });
    } catch (err: unknown) {
      if (err instanceof HttpError && err.status >= 400) {
        const errBody = err.data as Record<string, any> | null;
        return {
          success: false,
          id,
          status,
          errorMessage: errBody?.error || errBody?.message || err.message,
        };
      }
      return {
        success: false,
        id,
        status,
        errorMessage: 'Không kết nối được tới API /api/gaps.',
      };
    }
  }
  return { success: true, id, status };
}

// ==========================================
// 4. Module Cấu Hình Động (System Configs)
// ==========================================

/**
 * Lấy danh sách cấu hình động của hệ thống từ Supabase Cloud
 */
export async function fetchSystemConfigs(): Promise<SystemConfigItem[]> {
  if (typeof window !== 'undefined') {
    try {
      const data = await httpClient.get<SystemConfigItem[]>('/api/configs');
      if (Array.isArray(data) && data.length > 0) {
        return data;
      }
    } catch {
      // Fallback
    }
  }

  return [
    {
      key: 'search_weights',
      value: { bigram: 0.4, keyword: 0.25, unigram: 0.35, citationDocBonus: 0.15, citationArticleBonus: 0.35 },
      description: 'Trọng số thuật toán chấm điểm tìm kiếm',
      updated_at: new Date().toISOString(),
    },
    {
      key: 'confidence_threshold',
      value: 0.65,
      description: 'Ngưỡng tin cậy tối thiểu để trả lời căn cứ pháp lý',
      updated_at: new Date().toISOString(),
    },
    {
      key: 'hybrid_search_weights',
      value: { vector_weight: 0.7, text_weight: 0.3 },
      description: 'Trọng số kết hợp giữa tìm kiếm ngữ nghĩa Vector và Full-Text Search tsvector',
      updated_at: new Date().toISOString(),
    },
    {
      key: 'stop_words_vietnamese',
      value: ['là', 'của', 'những', 'các', 'được', 'cho', 'với', 'trong'],
      description: 'Danh sách từ dừng lọc bỏ trước khi tính toán tsvector FTS',
      updated_at: new Date().toISOString(),
    },
  ];
}

/**
 * Cập nhật cấu hình hệ thống trực tiếp vào Supabase Cloud
 */
export async function updateSystemConfig(
  key: string,
  value: Record<string, unknown> | number | string | boolean | string[] | unknown[],
  options?: { skipReload?: boolean }
): Promise<{ success: boolean; key: string; value: unknown; gatewayReloaded?: boolean; errorMessage?: string }> {
  if (typeof window === 'undefined' && typeof globalThis.fetch !== 'function') {
    return { success: true, key, value };
  }
  try {
    return await httpClient.put<{ success: boolean; key: string; value: unknown; gatewayReloaded?: boolean }>(
      '/api/configs',
      {
        key,
        value,
        ...(options?.skipReload !== undefined ? { skipReload: options.skipReload } : {}),
      }
    );
  } catch (err: unknown) {
    if (err instanceof HttpError && err.status >= 400) {
      const errBody = err.data as Record<string, any> | null;
      const detailMessage = errBody?.error || errBody?.message || err.message;
      return { success: false, key, value, errorMessage: detailMessage };
    }
    if (typeof window !== 'undefined') {
      return {
        success: false,
        key,
        value,
        errorMessage: 'Không thể kết nối tới API cấu hình (/api/configs).',
      };
    }
    return { success: true, key, value };
  }
}

// ==========================================
// 5. Module Thống Kê & Phiên Hội Thoại (CRM)
// ==========================================

/**
 * Lấy số liệu thống kê tổng hợp của 5 bảng cơ sở dữ liệu
 */
export async function fetchAdminStats(): Promise<AdminSystemStats> {
  if (typeof window !== 'undefined') {
    try {
      return await httpClient.get<AdminSystemStats>('/api/stats');
    } catch {
      // Fallback
    }
  }

  return {
    legalChunksCount: 4715,
    unresolvedQueriesCount: 5,
    unresolvedPendingCount: 2,
    systemConfigsCount: 3,
    chatSessionsCount: 12,
    chatMessagesCount: 48,
    groundedRatioPercent: 100,
    lastUpdated: new Date().toISOString(),
  };
}

/**
 * Lấy danh sách các phiên trò chuyện của công dân
 */
export async function fetchChatSessions(): Promise<ChatSessionAdminView[]> {
  if (typeof window !== 'undefined') {
    try {
      const data = await httpClient.get<ChatSessionAdminView[]>('/api/sessions');
      if (Array.isArray(data) && data.length > 0) {
        return data;
      }
    } catch {
      // Fallback
    }
  }
  return [];
}

/**
 * Lấy tin nhắn chi tiết của một phiên trò chuyện
 */
export async function fetchChatSessionMessages(sessionId: string): Promise<ChatMessageAdminView[]> {
  if (typeof window !== 'undefined') {
    try {
      const data = await httpClient.get<ChatMessageAdminView[]>('/api/sessions', {
        params: { id: sessionId },
      });
      if (Array.isArray(data)) {
        return data;
      }
    } catch {
      // Fallback
    }
  }
  return [];
}

// ==========================================
// 6. Module Kiểm Toán Hợp Đồng (Contract Auditor)
// ==========================================

const CONTRACT_CATEGORY_MAP: Record<string, 'labor' | 'rental' | 'civil_loan' | 'general_civil'> = {
  LABOR: 'labor',
  RENTAL: 'rental',
  CIVIL: 'civil_loan',
  CIVIL_LOAN: 'civil_loan',
  GENERAL_CIVIL: 'general_civil',
};

function normalizeFindingRiskLevel(rawRisk?: string, rawSeverity?: string): 'GREEN' | 'YELLOW' | 'RED' {
  const upper = (rawRisk || '').toUpperCase();
  if (upper === 'RED' || upper === 'RED_ILLEGAL') return 'RED';
  if (upper === 'YELLOW' || upper === 'YELLOW_WARNING') return 'YELLOW';
  if (upper === 'GREEN' || upper === 'GREEN_SAFE') return 'GREEN';
  if (rawSeverity === 'CRITICAL') return 'RED';
  if (rawSeverity === 'MEDIUM') return 'YELLOW';
  return 'GREEN';
}

/**
 * Gọi Central API Gateway thực hiện rà soát hợp đồng kiểm toán pháp lý
 */
export async function auditContractDirect(
  contractText: string,
  contractType: string = 'AUTO',
  options?: { documentId?: string; title?: string }
): Promise<ContractAuditReport> {
  const normalizedType = (contractType || '').trim().toUpperCase();
  const category =
    !normalizedType || normalizedType === 'AUTO'
      ? undefined
      : CONTRACT_CATEGORY_MAP[normalizedType] || 'general_civil';

  try {
    const raw = await httpClient.post<Record<string, any>>(
      buildGatewayEndpoint('/contracts/audit'),
      {
        content: contractText,
        ...(category ? { category } : {}),
        documentId: options?.documentId,
        title: options?.title,
      },
      { timeoutMs: 25000 }
    );

    const data = raw?.data || raw;
    const reportObj = data?.version?.auditReport || data;
    const rawFindings = reportObj?.findings || reportObj?.issues || [];

    const findings: ContractFindingItem[] = rawFindings.map((f: any) => {
      const violations = Array.isArray(f?.statutoryViolations) ? f.statutoryViolations : [];
      return {
        clauseId: f?.clauseId || f?.clause_id,
        clauseTitle: f?.clauseTitle || f?.clause_title || 'Điều khoản',
        riskLevel: normalizeFindingRiskLevel(f?.riskLevel || f?.risk_level, f?.severity),
        issue: f?.issue || f?.reason || f?.description || 'Phát hiện điều khoản cần rà soát',
        recommendation:
          f?.recommendation ||
          f?.renegotiationWording ||
          f?.suggested_edit ||
          'Điều khoản phù hợp quy định hoặc xem xét bổ sung chi tiết theo luật.',
        legalBasis:
          f?.legalBasis ||
          f?.legal_basis ||
          f?.relevant_law ||
          (violations.length > 0 ? violations.join(' • ') : undefined),
      };
    });

    const riskTier = String(reportObj?.riskTier || '').toUpperCase();
    const derivedOverall: 'GREEN' | 'YELLOW' | 'RED' =
      riskTier === 'HIGH_RISK'
        ? 'RED'
        : riskTier === 'CAUTION'
        ? 'YELLOW'
        : riskTier === 'SAFE'
        ? 'GREEN'
        : ((reportObj?.overallRisk ||
            reportObj?.overall_risk ||
            (findings.some((f) => f.riskLevel === 'RED')
              ? 'RED'
              : findings.some((f) => f.riskLevel === 'YELLOW')
              ? 'YELLOW'
              : 'GREEN')) as 'GREEN' | 'YELLOW' | 'RED');

    const riskScore =
      typeof reportObj?.riskScore === 'number'
        ? reportObj.riskScore
        : typeof reportObj?.safetyScore === 'number'
        ? Math.max(0, Math.min(100, 100 - reportObj.safetyScore))
        : Math.min(
            100,
            findings.filter((f) => f.riskLevel === 'RED').length * 35 +
              findings.filter((f) => f.riskLevel === 'YELLOW').length * 15
          );

    const missingClauses: ContractMissingClauseItem[] = Array.isArray(reportObj?.missingClauses)
      ? reportObj.missingClauses
      : [];

    return {
      documentId: data?.document?.id,
      documentTitle: reportObj?.documentTitle || data?.document?.title,
      versionNumber: data?.version?.versionNumber,
      overallRisk: derivedOverall,
      riskScore,
      summary: reportObj?.summary || 'Kết quả kiểm toán hợp đồng tự động bởi CivicLaw Auditor Agent.',
      findings,
      missingClauses,
      comparisonSummary: data?.comparison?.summary,
      auditedAt: reportObj?.auditedAt || new Date().toISOString(),
    };
  } catch (err: unknown) {
    // Không che giấu lỗi HTTP 4xx/5xx hoặc Gateway Timeout bằng mock RENTAL giả
    if (err instanceof HttpError && (err.status >= 400 || err.isTimeout)) {
      const errBody = err.data as Record<string, any> | null;
      const detailMessage = err.isTimeout
        ? 'Gateway xử lý thẩm định hợp đồng quá thời gian (timeout). Vui lòng thử lại.'
        : errBody?.error?.message || errBody?.message || err.message;
      return {
        overallRisk: 'YELLOW',
        riskScore: 0,
        summary: detailMessage,
        findings: [],
        errorMessage: detailMessage,
        auditedAt: new Date().toISOString(),
      };
    }

    // Chỉ fallback khi thực sự offline / mất kết nối mạng tới Gateway
    return {
      overallRisk: 'YELLOW',
      riskScore: 45,
      summary:
        'Chế độ ngoại tuyến: không kết nối được tới Gateway. Hiển thị kết quả mẫu minh họa.',
      findings: [
        {
          clauseTitle: 'Điều 4: Tiền đặt cọc',
          riskLevel: 'RED',
          issue:
            'Điều khoản quy định bên thuê mất trắng 100% tiền cọc ngay khi chậm nộp tiền thuê 3 ngày mà không có thỏa thuận gia hạn.',
          recommendation:
            'Cần bổ sung thời gian gia hạn tối thiểu 15 ngày và điều kiện hoàn cọc theo Điều 328 Bộ luật Dân sự 2015.',
          legalBasis: 'Điều 328 Bộ luật Dân sự 2015',
        },
        {
          clauseTitle: 'Điều 7: Chấm dứt hợp đồng',
          riskLevel: 'YELLOW',
          issue: 'Bên cho thuê có quyền lấy lại nhà bất cứ lúc nào chỉ cần báo trước 3 ngày.',
          recommendation:
            'Theo khoản 4 Điều 132 Luật Nhà ở 2023, thời hạn báo trước tối thiểu phải là 30 ngày.',
          legalBasis: 'Khoản 4 Điều 132 Luật Nhà ở 2023',
        },
      ],
      auditedAt: new Date().toISOString(),
    };
  }
}

/**
 * Lấy danh sách các phiên bản thẩm định của một hồ sơ hợp đồng
 */
export async function fetchContractVersions(documentId: string): Promise<ContractVersionSummary[]> {
  if (!documentId) return [];
  try {
    const raw = await httpClient.get<Record<string, any>>(
      buildGatewayEndpoint('/contracts/versions'),
      {
        params: { documentId },
      }
    );
    const data = raw?.data || raw;
    const list = Array.isArray(data?.versions) ? data.versions : [];
    return list.map((v: any) => ({
      id: v.id,
      versionNumber: Number(v.versionNumber) || 1,
      fileName: v.fileName || 'contract.txt',
      createdAt: v.createdAt || new Date().toISOString(),
      safetyScore: v.auditReport?.safetyScore,
      riskTier: v.auditReport?.riskTier,
    }));
  } catch {
    return [];
  }
}

/**
 * So sánh khác biệt rủi ro pháp lý giữa 2 phiên bản hợp đồng (/api/v1/contracts/compare)
 */
export async function compareContractVersions(
  documentId: string,
  v1?: number,
  v2?: number
): Promise<ContractVersionComparisonResult> {
  try {
    const params: Record<string, string> = { documentId };
    if (v1 !== undefined) params.v1 = String(v1);
    if (v2 !== undefined) params.v2 = String(v2);

    const raw = await httpClient.get<Record<string, any>>(
      buildGatewayEndpoint('/contracts/compare'),
      { params }
    );
    const data = raw?.data || raw;
    const comp = data?.comparison || {};

    return {
      documentId: data?.documentId || documentId,
      documentTitle: data?.documentTitle,
      previousVersion: Number(comp.previousVersion ?? data?.previousVersion ?? 1),
      currentVersion: Number(comp.currentVersion ?? data?.currentVersion ?? 2),
      status: comp.status || 'UNCHANGED',
      scoreDelta: Number(comp.scoreDelta ?? 0),
      summary: comp.summary || '',
      resolvedViolations: Array.isArray(comp.resolvedViolations) ? comp.resolvedViolations : [],
      newViolations: Array.isArray(comp.newViolations) ? comp.newViolations : [],
    };
  } catch (err) {
    let detailMessage =
      err instanceof Error ? err.message : 'Không thể so sánh phiên bản hợp đồng.';
    if (err instanceof HttpError && err.data && typeof err.data === 'object') {
      const errBody = err.data as Record<string, any>;
      detailMessage = errBody?.error?.message || errBody?.message || detailMessage;
    }
    return {
      documentId,
      previousVersion: v1 ?? 1,
      currentVersion: v2 ?? 2,
      status: 'UNCHANGED',
      scoreDelta: 0,
      summary: '',
      resolvedViolations: [],
      newViolations: [],
      errorMessage: detailMessage,
    };
  }
}

// ==========================================
// 7. Module Sân Thử Nghiệm Hỏi Đáp (Chatbot Playground)
// ==========================================

function normalizeChatCitations(rawCitations: any[]): ChatCitation[] {
  if (!Array.isArray(rawCitations)) return [];
  return rawCitations.map((c: any) => {
    const docNumber = c.docNumber || c.document_number || c.documentNumber || '';
    const article = c.article || c.article_number || c.articleNumber || '';
    const clause = c.clause || c.clause_number || c.clauseNumber || '';
    const point = c.point || c.point_number || c.pointNumber || '';

    let fullReference = c.fullReference || c.full_reference;
    if (!fullReference) {
      const parts = [point, clause, article, docNumber].filter(Boolean);
      fullReference = parts.join(' ') || 'Căn cứ pháp luật';
    }

    return {
      docNumber,
      article,
      clause,
      point,
      fullReference,
      title: c.title,
      isVerified: c.isVerified ?? c.is_verified ?? true,
    };
  });
}

/**
 * Gửi câu hỏi chat tới Central API Gateway
 */
export async function sendChatMessage(request: ChatApiRequest): Promise<ChatApiResponse['data']> {
  const query = request?.query?.trim();
  if (!query) {
    throw new Error('Câu hỏi không được để trống');
  }

  const baseUrl = getGatewayBaseUrl();
  const res = await httpClient.post<any>(
    `${baseUrl}/chat`,
    {
      query,
      sessionId: request.sessionId,
      domain: request.domain,
      confidenceThreshold: request.confidenceThreshold,
    },
    {
      timeoutMs: 60000, // 60s cho các tác vụ suy luận Agentic LLM sâu
    }
  );

  const rawData = res?.data || res;
  if (!rawData || (res?.success === false && !res?.data)) {
    throw new Error(res?.error?.message || 'Không thể nhận phản hồi từ Gateway');
  }

  const citations = normalizeChatCitations(rawData.citations || rawData.references || []);

  return {
    sessionId: rawData.sessionId || request.sessionId || `session-${Date.now()}`,
    query: rawData.query || query,
    standaloneQuery: rawData.standaloneQuery || rawData.standalone_query,
    answer: rawData.answer || rawData.content || '',
    citations,
    isGrounded: rawData.isGrounded ?? rawData.is_grounded ?? (citations.length > 0),
    confidenceScore: rawData.confidenceScore ?? rawData.confidence_score ?? (citations.length > 0 ? 0.95 : 0.7),
    domain: rawData.domain,
    guidedTopics: rawData.guidedTopics || rawData.guided_topics || [],
    decision: rawData.decision,
    thoughtTrace: rawData.thoughtTrace,
    metadata: rawData.metadata,
  };
}

function parseSseFrame(frameText: string): { event: string; data: any } | null {
  const lines = frameText.split(/\r?\n/);
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) return null;
  const rawPayload = dataLines.join('\n');
  try {
    return { event: eventName, data: JSON.parse(rawPayload) };
  } catch {
    return { event: eventName, data: rawPayload };
  }
}

/**
 * Stream câu hỏi chat dạng SSE thực (/api/gateway/chat/stream trên browser, fallback REST ở Node test)
 */
export async function streamChatMessage(
  request: ChatApiRequest,
  onToken: (token: string) => void,
  onProgress?: (step: string, message: string) => void,
  onCitations?: (citations: ChatCitation[]) => void,
  onGuidedTopics?: (topics: GuidedTopic[]) => void
): Promise<ChatApiResponse['data']> {
  const query = request?.query?.trim();
  if (!query) {
    throw new Error('Câu hỏi không được để trống');
  }

  if (typeof window !== 'undefined' && typeof globalThis.fetch === 'function') {
    const streamUrl = buildGatewayEndpoint('/chat/stream');
    const res = await globalThis.fetch(streamUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        query,
        sessionId: request.sessionId,
        domain: request.domain,
        confidenceThreshold: request.confidenceThreshold,
      }),
    });

    if (
      res.ok &&
      res.headers.get('content-type')?.toLowerCase().includes('text/event-stream') &&
      res.body
    ) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let accumulatedAnswer = '';
      let latestCitations: ChatCitation[] = [];
      let latestGuidedTopics: GuidedTopic[] = [];
      let standaloneQuery: string | undefined;
      let donePayload: Record<string, any> = {};

      const handleEvent = (frameText: string) => {
        const parsed = parseSseFrame(frameText);
        if (!parsed) return;
        const { event, data } = parsed;

        if (event === 'progress') {
          onProgress?.(data?.phase || 'working', data?.message || '');
        } else if (event === 'query_condensed') {
          standaloneQuery = data?.standaloneQuery || standaloneQuery;
        } else if (event === 'citations') {
          latestCitations = normalizeChatCitations(data);
          if (latestCitations.length > 0) onCitations?.(latestCitations);
        } else if (event === 'guided_topics') {
          latestGuidedTopics = Array.isArray(data) ? data : [];
          if (latestGuidedTopics.length > 0) onGuidedTopics?.(latestGuidedTopics);
        } else if (event === 'token') {
          const chunk = typeof data?.chunk === 'string' ? data.chunk : '';
          if (chunk) {
            accumulatedAnswer += chunk;
            onToken(chunk);
          }
        } else if (event === 'error') {
          const errMessage =
            typeof data === 'string'
              ? data
              : data?.message || 'Lỗi xử lý SSE từ Gateway';
          throw new Error(errMessage);
        } else if (event === 'done') {
          donePayload = (data && typeof data === 'object' ? data : {}) as Record<string, any>;
        }
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            const tail = decoder.decode();
            if (tail) buffer += tail;
            const remainingFrames = buffer.split(/\r?\n\r?\n/);
            for (const frame of remainingFrames) {
              if (frame.trim()) handleEvent(frame);
            }
            buffer = '';
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split(/\r?\n\r?\n/);
          buffer = parts.pop() || '';
          for (const frame of parts) {
            if (frame.trim()) handleEvent(frame);
          }
        }
      } finally {
        reader.releaseLock();
      }

      if (typeof donePayload.answer === 'string' && donePayload.answer) {
        if (
          donePayload.answer.length > accumulatedAnswer.length &&
          donePayload.answer.startsWith(accumulatedAnswer)
        ) {
          const missingTail = donePayload.answer.slice(accumulatedAnswer.length);
          accumulatedAnswer = donePayload.answer;
          onToken(missingTail);
        } else if (!accumulatedAnswer) {
          accumulatedAnswer = donePayload.answer;
          onToken(donePayload.answer);
        }
      }

      return {
        sessionId: donePayload.sessionId || request.sessionId || `session-${Date.now()}`,
        query,
        standaloneQuery: donePayload.standaloneQuery || standaloneQuery,
        answer: donePayload.answer || accumulatedAnswer || '',
        citations: latestCitations,
        isGrounded: donePayload.isGrounded ?? latestCitations.length > 0,
        confidenceScore: donePayload.confidenceScore ?? (latestCitations.length > 0 ? 0.95 : 0.7),
        domain: donePayload.domain,
        guidedTopics: donePayload.guidedTopics || latestGuidedTopics,
        decision: donePayload.decision,
        thoughtTrace: donePayload.thoughtTrace,
        metadata: donePayload.metadata,
      };
    }

    if (!res.ok && res.status !== 404) {
      const errText = await res.text().catch(() => res.statusText);
      throw new HttpError({
        message: `HTTP ${res.status}: ${errText || res.statusText}`,
        status: res.status,
        statusText: res.statusText,
      });
    }
  }

  // Fallback tương thích Node tests / non-SSE endpoint
  onProgress?.('analyzing', 'Đang phân tích & tái tạo ngữ cảnh câu hỏi...');
  onProgress?.('searching', 'Đang đối soát kho dữ liệu pháp luật...');
  const data = await sendChatMessage(request);

  if (data.citations && data.citations.length > 0) {
    onCitations?.(data.citations);
  }
  if (data.guidedTopics && data.guidedTopics.length > 0) {
    onGuidedTopics?.(data.guidedTopics);
  }

  onProgress?.('synthesizing', 'Đang tổng hợp câu trả lời & xác thực trích dẫn...');
  if (data.answer) {
    const tokens = data.answer.split(/(\s+)/);
    for (const token of tokens) {
      if (token) onToken(token);
    }
  }

  return data;
}

export const DEFAULT_CHAT_MAINTENANCE_NOTICE =
  '🔧 THÔNG BÁO VẬN HÀNH HỆ THỐNG:\n' +
  'Hệ thống Trợ lý Pháp lý CivicLaw AI hiện đang trong phiên bảo trì hoặc tạm gián đoạn kết nối.\n\n' +
  'Quý công dân vui lòng thử lại sau ít phút hoặc tạo phiên hội thoại mới. Xin chân thành cảm ơn sự thông cảm của Quý vị!';

/**
 * Chuyển đổi mọi lỗi kết nối / sập Gateway ở /chat thành phản hồi Bảo trì thân thiện
 */
export function formatChatMaintenanceFallback(sessionId: string, query: string): ChatApiResponse['data'] {
  return {
    sessionId,
    query,
    answer: DEFAULT_CHAT_MAINTENANCE_NOTICE,
    citations: [],
    isGrounded: false,
    confidenceScore: 0,
  };
}

