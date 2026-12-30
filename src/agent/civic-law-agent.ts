import {
  AgentDecision,
  AgentProgressEvent,
  AgentTool,
  CivicLawAgentOptions,
  CivicLawAgentRequest,
  CivicLawAgentResponse,
  DEFAULT_CIVIC_LAW_AGENT_OPTIONS,
  LegalDomain,
} from './types.js';
import {
  DOMAINS_LANDSCAPE_DATA,
  detectExploratoryDomain,
  formatHonestFallback,
  formatLandscapeSynthesis,
  getDomainLandscape,
  isOutOfScopeDomain,
} from './domain-landscape.js';
import { ContractAuditorAgent } from '../contract/contract-auditor-agent.js';
import { ClauseSegmenter } from '../contract/clause-segmenter.js';
import { ContractAuditReport, RiskLevel } from '../contract/types.js';
import { VersionDiffEngine } from '../contract/version-diff-engine.js';
import { IContractVersionStore } from '../contract/version-types.js';
import { RegexCitationVerifier } from '../rag/citation-verifier.js';
import { GroundedCitation, ILlmProvider, IRagPipeline, RagQueryResponse } from '../rag/types.js';
import { LegalSearchEngine } from '../search/engine.js';
import { removeVietnameseDiacritics } from '../search/gap-queue.js';
import { LegalChunk } from '../ingestion/types.js';
import { ConversationPersona, DEFAULT_CONVERSATION_PERSONA } from '../session/persona.js';

const OPEN_TOPIC_SWITCH_PATTERNS = [
  /(?:^|\s)(?:tìm\s+(?:hiểu\s+)?(?:ý|chủ\s+đề|vấn\s+đề|mảng)\s+khác|hỏi\s+(?:cái|ý|chủ\s+đề|vấn\s+đề)\s+khác|chuyển\s+(?:ý|chủ\s+đề|vấn\s+đề)\s*(?:khác)?|còn\s+(?:lĩnh\s+vực|luật|mảng)\s+nào\s+nữa)(?=$|[\s,!?.])/i,
];

function isOpenTopicSwitchRequest(query: string): boolean {
  const trimmed = (query || '').trim();
  if (!trimmed) return false;
  const matchesSwitch = OPEN_TOPIC_SWITCH_PATTERNS.some((p) => p.test(trimmed));
  if (!matchesSwitch) return false;

  // Nếu người dùng đã nêu kèm lĩnh vực hoặc nội dung cụ thể (vd: "chuyển sang bảo hiểm xã hội", "hỏi vấn đề khác về lương thử việc") -> KHÔNG phải câu hỏi mở
  if (detectExploratoryDomain(trimmed)) return false;
  const hasConcreteTopicAfterPrep =
    /(?:^|\s)(?:sang|về)\s+(?:vụ\s+|chủ\s+đề\s+|vấn\s+đề\s+|mảng\s+|lĩnh\s+vực\s+|luật\s+)?(?!(?:ý|chủ\s+đề|vấn\s+đề|cái|mảng)\s+khác\b)[^\s,!.?]+(?:\s+[^\s,!.?]+){1,}/i.test(
      trimmed
    );
  if (hasConcreteTopicAfterPrep) return false;

  return trimmed.split(/\s+/).length <= 12;
}

const RISK_LABEL_VI: Record<RiskLevel, string> = {
  RED_ILLEGAL: '🔴 TRÁI LUẬT / RỦI RO CAO',
  YELLOW_WARNING: '🟡 CẦN LƯU Ý / ĐÀM PHÁN LẠI',
  GREEN_SAFE: '🟢 HỢP LỆ / AN TOÀN',
};

const MIN_AUDIT_QUOTED_CHARS = 15;
const MIN_CONTRACT_PAYLOAD_CHARS = 20;
const MIN_SUBQUERY_WORDS = 4;
const MIN_COMPARE_WORDS = 2;
const MAX_SIMPLE_COMPARE_SUBJECT_WORDS = 4;
const DEFAULT_MAX_SUB_QUERIES = 2;
const SYNTHESIS_LLM_TEMPERATURE = 0.1;

export function isContractClauseAuditRequest(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  const folded = removeVietnameseDiacritics(trimmed).toLowerCase();

  const hasReviewIntent =
    /(?:kiem\s+tra|ra\s+soat|tham\s+dinh|audit|check|danh\s+gia|soi\s+bay|co\s+trai\s+luat|co\s+hop\s+phap|co\s+hop\s+le)/i.test(
      folded
    );
  const hasContractNoun = /(?:hop\s+dong|dieu\s+khoan)/i.test(folded);
  const hasNumberedClause = /(?:^|[\s:"'(])(?:dieu|khoan)\s*\d+\s*(?:[:.]|\s+)/i.test(folded);
  const citesStatutoryDocument =
    /(?:nghi\s+dinh|bo\s+luat|luat\s+(?:lao\s+dong|nha\s+o|bhxh|bao\s+hiem|trat\s+tu|dan\s+su)|thong\s+tu)\s*(?:\d{1,4}\/\d{4}|20\d{2})?/i.test(
      folded
    );
  const hasStatuteQuestion =
    /\b(?:phat\s+bao\s+nhieu|muc\s+phat|la\s+bao\s+lau|bao\s+nhieu\s+ngay|quy\s+dinh\s+o\s+dau)\b/i.test(
      folded
    );
  const isPureDefinitionQuestion =
    /\b(?:la\s+gi|co\s+nghia\s+la|gom\s+nhung\s+gi|nhu\s+the\s+nao)\b/i.test(folded);

  const hasQuotedOrColonClause =
    trimmed.includes(':') || new RegExp(`["'“”].{${MIN_AUDIT_QUOTED_CHARS},}["'“”]`).test(trimmed);
  const hasConcreteClauseDetails =
    /\d+\s*(?:ngay|thang|nam|%|trieu|dong)/i.test(folded) ||
    /(?:thu\s+viec|khong\s+dong\s+bhxh|mat.*luong|khong\s+duoc\s+huong\s+luong|siet\s+no|tich\s+thu|don\s+di|bao\s+truoc|hoan\s+coc|lai\s+suat)/i.test(
      folded
    );

  // Loại trừ các câu tra cứu điều văn bản quy phạm pháp luật (vd: "Điều 25 Bộ luật Lao động 2019 là bao lâu?")
  if (citesStatutoryDocument && !hasContractNoun) {
    return false;
  }

  if (hasNumberedClause && (hasReviewIntent || hasContractNoun) && !hasStatuteQuestion) {
    return true;
  }

  return (
    hasReviewIntent &&
    hasContractNoun &&
    !isPureDefinitionQuestion &&
    (hasQuotedOrColonClause || hasConcreteClauseDetails)
  );
}

function extractContractClausePayload(rawText: string): string {
  const trimmed = rawText.trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const prefixFolded = removeVietnameseDiacritics(trimmed.slice(0, colonIdx)).toLowerCase();
    const hasClauseBeforeColon = /(?:^|\s)(?:dieu|khoan)\s*\d+$/i.test(prefixFolded.trim());
    const afterColon = trimmed.slice(colonIdx + 1).trim();
    if (!hasClauseBeforeColon && afterColon.length >= MIN_CONTRACT_PAYLOAD_CHARS) {
      return afterColon.replace(/^["'“]+|["'”]+$/g, '').trim();
    }
  }
  return trimmed;
}

function formatContractAuditChatAnswer(report: ContractAuditReport): string {
  const lines: string[] = [
    `**Kết quả rà soát điều khoản (${report.category}) — Điểm an toàn: ${report.safetyScore}/100**`,
    '',
  ];

  for (const f of report.findings) {
    lines.push(`- ${RISK_LABEL_VI[f.riskLevel]} — **${f.clauseTitle}**`);
    lines.push(`  - *Nhận định:* ${f.reason}`);
    if (f.statutoryViolations.length > 0) {
      lines.push(`  - *Căn cứ pháp luật:* [${f.statutoryViolations.join('; ')}]`);
    }
    if (f.renegotiationWording) {
      lines.push(`  - *Gợi ý sửa đổi:* ${f.renegotiationWording}`);
    }
  }

  return lines.join('\n');
}

/**
 * Tách câu hỏi đa ý / so sánh thành tối đa maxSubQueries truy vấn con độc lập
 */
export function decomposeMultiIntentQuery(
  query: string,
  maxSubQueries: number = DEFAULT_MAX_SUB_QUERIES
): string[] {
  const trimmed = (query || '').trim();
  if (!trimmed || maxSubQueries < DEFAULT_MAX_SUB_QUERIES) return [];

  // 1. Câu hỏi so sánh có chữ "giữa A với/và B"
  const compareBetween = trimmed.match(
    /^(?:(?:hãy|hay)\s+)?so\s*s[aá]nh\s+(.+?)\s+gi[uữ]a\s+(.+?)\s+(?:v[oớ]i|v[aà]|so\s+v[oớ]i)\s+([^?.!]+)[?.!]?$/i
  );
  if (compareBetween) {
    const topic = compareBetween[1].trim();
    const partA = `${topic} ${compareBetween[2].trim()}`.trim();
    const partB = `${topic} ${compareBetween[3].trim()}`.trim();
    return Array.from(new Set([partA, partB])).slice(0, maxSubQueries);
  }

  // 2. Câu hỏi so sánh tổng quát: "So sánh <prefix> <A> với/và <B>"
  const compareSimple = trimmed.match(
    /^(?:(?:hãy|hay)\s+)?so\s*s[aá]nh\s+(.+?)\s+(?:v[oớ]i|v[aà]|so\s+v[oớ]i)\s+([^?.!]+)[?.!]?$/i
  );
  if (compareSimple) {
    const left = compareSimple[1].trim();
    const right = compareSimple[2].trim();
    const leftWords = left.split(/\s+/);
    const rightWords = right.split(/\s+/);
    if (leftWords.length > rightWords.length + 1 && rightWords.length <= MAX_SIMPLE_COMPARE_SUBJECT_WORDS) {
      const prefix = leftWords.slice(0, leftWords.length - rightWords.length).join(' ');
      const subjectA = leftWords.slice(leftWords.length - rightWords.length).join(' ');
      return Array.from(new Set([`${prefix} ${subjectA}`, `${prefix} ${right}`])).slice(
        0,
        maxSubQueries
      );
    }
    if (leftWords.length >= MIN_COMPARE_WORDS && rightWords.length >= MIN_COMPARE_WORDS) {
      return Array.from(new Set([left, right])).slice(0, maxSubQueries);
    }
  }

  // 3. Câu ghép nhiều vế độc lập ngăn cách bởi "; ", "? ", ", còn ", ", đồng thời ", ", và "
  const parts = trimmed
    .split(/\s*(?:;|[?]\s+|,\s*(?:và|va|còn|con|đồng\s+thời|dong\s+thoi)\s+)\s*/i)
    .map((p) => p.replace(/[?.!]+$/g, '').trim())
    .filter((p) => p.split(/\s+/).length >= MIN_SUBQUERY_WORDS);

  const uniqueParts = Array.from(new Set(parts));
  return uniqueParts.length >= DEFAULT_MAX_SUB_QUERIES ? uniqueParts.slice(0, maxSubQueries) : [];
}

export function extractContractCompareInput(
  rawText: string
): { documentId: string; v1?: number; v2?: number } | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;
  const folded = removeVietnameseDiacritics(trimmed).toLowerCase();
  const hasCompareIntent =
    /(?:so\s+sanh|doi\s+chieu|khac\s+biet|diff|bien\s+thien)/i.test(folded) &&
    /(?:hop\s+dong|phien\s+ban|ban\s+v?\d|version)/i.test(folded);
  if (!hasCompareIntent) return null;

  const uuidMatch = trimmed.match(
    /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i
  );
  const docIdMatch =
    uuidMatch ||
    trimmed.match(/\b(doc[-_][a-z0-9_-]+)\b/i) ||
    trimmed.match(/(?:m[aã]|id|h[oồ]\s+s[oơ])\s*[:#]?\s*([a-z0-9_-]{6,})/i);
  if (!docIdMatch?.[1]) return null;

  const versionMatches = Array.from(
    folded.matchAll(/\b(?:v|ban|phien\s+ban|version)\s*([1-9]\d*)\b/gi)
  ).map((m) => Number(m[1]));

  return {
    documentId: docIdMatch[1],
    v1: versionMatches.length >= 2 ? versionMatches[0] : undefined,
    v2: versionMatches.length >= 2 ? versionMatches[1] : undefined,
  };
}

export interface CivicLawAgentDependencies {
  ragPipeline?: IRagPipeline;
  llmProvider?: ILlmProvider;
  synthesisLlmProvider?: ILlmProvider;
  searchEngine?: LegalSearchEngine;
  contractAuditor?: ContractAuditorAgent;
  versionStore?: IContractVersionStore;
}

/**
 * CivicLaw Legal Agent với cơ chế suy luận Bounded ReAct (Thought -> Action -> Observation)
 * 
 * Khả năng cốt lõi:
 * 1. Exploratory / Broad Inquiry: Khi công dân hỏi tổng quan (vd: 'Cho Tôi về Giao thông đường bộ'),
 *    Agent kích hoạt tool `domain_landscape` để tổng hợp bản đồ lộ trình pháp lý và gợi ý chủ đề tương tác.
 * 2. Specific Legal Inquiry / Violation: Khi công dân hỏi vi phạm hoặc tình huống cụ thể (vd: 'Vượt đèn đỏ xe máy...'),
 *    Agent định tuyến sang tool `search_legal_code` (RAG Pipeline) để truy xuất căn cứ và trích dẫn chính thống.
 * 3. Out of Scope / DB Bounds: Khi công dân hỏi lĩnh vực ngoài 7 văn bản luật (6 lĩnh vực) trong DB (vd: Hình sự, Thuế),
 *    Agent kích hoạt tool `honest_fallback` để phản hồi minh bạch, trung thực, không ảo giác.
 */
export class CivicLawAgent {
  private config: Required<CivicLawAgentOptions>;
  private ragPipeline?: IRagPipeline;
  private llmProvider?: ILlmProvider;
  private synthesisLlmProvider?: ILlmProvider;
  private searchEngine?: LegalSearchEngine;
  private contractAuditor?: ContractAuditorAgent;
  private versionStore?: IContractVersionStore;
  private citationVerifier = new RegexCitationVerifier();
  private tools: Map<string, AgentTool> = new Map();

  constructor(
    customConfig?: CivicLawAgentOptions,
    dependencies?: CivicLawAgentDependencies
  ) {
    this.config = {
      ...DEFAULT_CIVIC_LAW_AGENT_OPTIONS,
      ...(customConfig || {}),
    };
    this.ragPipeline = dependencies?.ragPipeline;
    this.llmProvider = dependencies?.llmProvider;
    this.synthesisLlmProvider = dependencies?.synthesisLlmProvider;
    this.searchEngine = dependencies?.searchEngine;
    this.contractAuditor = dependencies?.contractAuditor;
    this.versionStore = dependencies?.versionStore;

    this.registerBuiltInTools();
  }

  /**
   * Đăng ký các công cụ nội bộ của Agent
   */
  private registerBuiltInTools(): void {
    // 1. Tool Toàn cảnh lĩnh vực (Domain Landscape)
    this.tools.set('domain_landscape', {
      name: 'domain_landscape',
      description: 'Tổng hợp bản đồ quy định pháp luật và gợi ý chủ đề tương tác khi công dân hỏi tổng quan về 1 trong 6 lĩnh vực.',
      execute: async (input: { domain: LegalDomain }) => {
        const landscape = getDomainLandscape(input.domain);
        if (!landscape) {
          throw new Error(`Không tìm thấy dữ liệu toàn cảnh cho lĩnh vực: ${input.domain}`);
        }

        const answer = formatLandscapeSynthesis(landscape);

        // Tạo trích dẫn căn cứ chính thống cho các văn bản thuộc lĩnh vực
        const citations: GroundedCitation[] = landscape.documents.map((doc) => ({
          fullReference: `${doc.title} (${doc.officialRef})`,
          article: 'Toàn văn',
          docNumber: doc.docNumber,
          isVerified: true,
        }));

        // Chuyển đổi tài liệu thành các chunks ngữ cảnh đại diện
        const verifiedSources: LegalChunk[] = landscape.documents.map((doc) => ({
          id: `landscape-${doc.docNumber}`,
          docNumber: doc.docNumber,
          domain: doc.domain === 'INSURANCE' ? 'SOCIAL_INSURANCE' : doc.domain,
          article: 'Toàn văn',
          content: `${doc.title}. ${doc.scopeDescription}. Chuyên đề trọng tâm: ${doc.keyTopics.join(', ')}.`,
          fullReference: doc.officialRef,
          keywords: doc.keyTopics,
        }));

        const response: CivicLawAgentResponse = {
          answer,
          isGrounded: true,
          confidenceScore: 0.98,
          citations,
          verifiedSources,
          fallbackTriggered: false,
          domain: landscape.domain,
          guidedTopics: landscape.guidedTopics,
          metadata: {
            agentMode: 'DOMAIN_LANDSCAPE',
            domain: landscape.domain,
          },
        };

        return response;
      },
    });

    // 2. Tool Tra cứu điều khoản cụ thể (Search Legal Code via RAG)
    this.tools.set('search_legal_code', {
      name: 'search_legal_code',
      description: 'Truy xuất các điều khoản, chế tài xử phạt cụ thể từ cơ sở dữ liệu pháp luật qua RAG Pipeline.',
      execute: async (input: {
        query: string;
        domain?: string;
        confidenceThreshold?: number;
        persona?: ConversationPersona;
        rawUserQuery?: string;
        history?: Array<{ role: string; content: string }>;
        skipGapRecording?: boolean;
      }) => {
        if (this.ragPipeline) {
          const ragResult = await this.ragPipeline.query({
            query: input.query,
            domain: input.domain,
            confidenceThreshold: input.confidenceThreshold ?? this.config.confidenceThreshold,
            persona: input.persona,
            rawUserQuery: input.rawUserQuery,
            history: input.history,
            skipGapRecording: input.skipGapRecording,
          });

          // Nếu RAG truy xuất thành công và có căn cứ được xác minh
          if (!ragResult.fallbackTriggered && ragResult.isGrounded && ragResult.citations?.length > 0) {
            const response: CivicLawAgentResponse = {
              ...ragResult,
              metadata: {
                ...(ragResult.metadata || {}),
                agentMode: 'SEARCH_LEGAL_CODE',
              },
            };
            return response;
          }

          // Khi có RAG pipeline thật, trả về ragResult để vòng ReAct (Query Rewrite Retry) hoặc Fallback xử lý chuẩn
          const response: CivicLawAgentResponse = {
            ...ragResult,
            metadata: {
              ...(ragResult.metadata || {}),
              agentMode: 'SEARCH_LEGAL_CODE',
            },
          };
          return response;
        }

        // Fallback khi không có RAG pipeline (In-memory mock/offline mode)
        return this.createOfflineSearchFallback(input.query, input.domain);
      },
    });

    // 3. Tool Phản hồi Trung thực ngoài phạm vi (Honest Fallback)
    this.tools.set('honest_fallback', {
      name: 'honest_fallback',
      description: 'Phản hồi trung thực khi câu hỏi nằm ngoài phạm vi cơ sở dữ liệu 7 văn bản luật (6 lĩnh vực), hướng dẫn công dân nguồn tra cứu chính thống.',
      execute: async (input: { query: string; detectedTopic?: string }) => {
        const answer = formatHonestFallback(input.query, input.detectedTopic);

        const response: CivicLawAgentResponse = {
          answer,
          isGrounded: false,
          confidenceScore: 0.0,
          citations: [],
          verifiedSources: [],
          fallbackTriggered: true,
          metadata: {
            agentMode: 'HONEST_FALLBACK',
            outOfScopeTopic: input.detectedTopic,
          },
        };
        return response;
      },
    });

    // 4. Tool Điều hướng khi người dùng muốn tìm hiểu ý khác (Direct Clarification)
    this.tools.set('direct_clarification', {
      name: 'direct_clarification',
      description: 'Gợi ý 6 lĩnh vực pháp luật và chủ đề mẫu khi người dùng muốn chuyển sang tìm ý khác.',
      execute: async (input: { persona?: ConversationPersona }) => {
        const persona = input.persona || DEFAULT_CONVERSATION_PERSONA;
        const landscapes = Object.values(DOMAINS_LANDSCAPE_DATA);
        const guidedTopics = landscapes.map((l) => l.guidedTopics[0]).filter(Boolean);
        const domainLines = landscapes
          .map((l) => `- ${l.icon} **${l.domainNameVi}:** ${l.guidedTopics[0]?.sampleQuery || l.summary}`)
          .join('\n');

        const userTitle =
          persona.userPronoun.charAt(0).toUpperCase() + persona.userPronoun.slice(1);
        const answer =
          `Được chứ ${persona.userPronoun}! ${persona.assistantPronoun} sẵn sàng hỗ trợ ${persona.userPronoun} chuyển sang tìm hiểu vấn đề khác trong 6 lĩnh vực dưới đây:\n\n` +
          `${domainLines}\n\n` +
          `${userTitle} cứ nhắn trực tiếp tình huống hoặc điều luật muốn tra cứu cho ${persona.assistantPronoun} nhé!`;

        const response: CivicLawAgentResponse = {
          answer,
          isGrounded: true,
          confidenceScore: 0.95,
          citations: [],
          verifiedSources: [],
          fallbackTriggered: false,
          guidedTopics,
          metadata: {
            agentMode: 'DIRECT_CLARIFICATION',
          },
        };
        return response;
      },
    });

    // 5. Tool Kiểm toán điều khoản hợp đồng ngay trong Chat (Unified Agentic AI)
    this.tools.set('audit_contract_clause', {
      name: 'audit_contract_clause',
      description: 'Thẩm định điều khoản hợp đồng lao động, thuê nhà, vay tài sản và phát hiện bẫy pháp lý.',
      execute: async (input: { clauseText: string }) => {
        const auditor =
          this.contractAuditor ||
          new ContractAuditorAgent(undefined, {
            searchEngine: this.searchEngine,
            llmProvider: this.llmProvider,
          });
        const clausePayload = extractContractClausePayload(input.clauseText);
        // Bảo toàn category từ câu gốc trước khi cắt tiền tố (vd: "...hợp đồng lao động này: ...")
        const fullCategory = ClauseSegmenter.detectCategory(input.clauseText);
        const payloadCategory = ClauseSegmenter.detectCategory(clausePayload);
        const detectedCategory =
          fullCategory !== 'general_civil' ? fullCategory : payloadCategory;
        const report = await auditor.auditContract(clausePayload, detectedCategory);

        const seenCitations = new Set<string>();
        const citations: GroundedCitation[] = [];
        for (const finding of report.findings) {
          for (const ref of finding.statutoryViolations) {
            if (!ref || seenCitations.has(ref)) continue;
            seenCitations.add(ref);
            citations.push({
              fullReference: ref,
              article: '',
              docNumber: '',
              isVerified: true,
            });
          }
        }

        const hasRiskyFinding = report.findings.some((f) => f.riskLevel !== 'GREEN_SAFE');
        const response: CivicLawAgentResponse = {
          answer: formatContractAuditChatAnswer(report),
          isGrounded: !hasRiskyFinding || citations.length > 0,
          confidenceScore: Number((report.safetyScore / 100).toFixed(2)),
          citations,
          verifiedSources: [],
          fallbackTriggered: false,
          metadata: {
            agentMode: 'AUDIT_CONTRACT_CLAUSE',
            contractCategory: report.category,
            safetyScore: report.safetyScore,
            riskTier: report.riskTier,
            redCount: report.stats.redCount,
            yellowCount: report.stats.yellowCount,
          },
        };
        return response;
      },
    });

    // 6. Tool So sánh Phiên bản Hợp đồng (VersionDiff Agentic Tool)
    this.tools.set('compare_contract_versions', {
      name: 'compare_contract_versions',
      description: 'So sánh biến thiên rủi ro pháp lý giữa 2 phiên bản của cùng một hồ sơ hợp đồng.',
      execute: async (input: { documentId: string; v1?: number; v2?: number }) => {
        if (!this.versionStore) {
          return {
            answer:
              'Hệ thống chưa kết nối kho lưu trữ phiên bản hợp đồng (`versionStore`), chưa thể so sánh các phiên bản.',
            isGrounded: false,
            confidenceScore: 0,
            citations: [],
            verifiedSources: [],
            fallbackTriggered: true,
            metadata: { agentMode: 'COMPARE_CONTRACT_VERSIONS' },
          } satisfies CivicLawAgentResponse;
        }

        const doc = await this.versionStore.getDocument(input.documentId);
        if (!doc) {
          return {
            answer: `Không tìm thấy hồ sơ hợp đồng mang mã "${input.documentId}". Vui lòng kiểm tra lại mã hồ sơ.`,
            isGrounded: false,
            confidenceScore: 0,
            citations: [],
            verifiedSources: [],
            fallbackTriggered: true,
            metadata: { agentMode: 'COMPARE_CONTRACT_VERSIONS', documentId: input.documentId },
          } satisfies CivicLawAgentResponse;
        }

        const versions = (await this.versionStore.listVersions(input.documentId)).sort(
          (a, b) => a.versionNumber - b.versionNumber
        );
        if (versions.length < 2) {
          return {
            answer: `Hồ sơ "${doc.title}" hiện mới có ${versions.length} phiên bản, cần ít nhất 2 phiên bản để so sánh biến thiên rủi ro.`,
            isGrounded: false,
            confidenceScore: 0.5,
            citations: [],
            verifiedSources: [],
            fallbackTriggered: true,
            metadata: { agentMode: 'COMPARE_CONTRACT_VERSIONS', documentId: doc.id },
          } satisfies CivicLawAgentResponse;
        }

        const prev =
          input.v1 !== undefined
            ? versions.find((v) => v.versionNumber === input.v1)
            : versions[versions.length - 2];
        const curr =
          input.v2 !== undefined
            ? versions.find((v) => v.versionNumber === input.v2)
            : versions[versions.length - 1];

        if (!prev || !curr) {
          return {
            answer: `Không tìm thấy phiên bản được yêu cầu để so sánh trong hồ sơ "${doc.title}".`,
            isGrounded: false,
            confidenceScore: 0,
            citations: [],
            verifiedSources: [],
            fallbackTriggered: true,
            metadata: { agentMode: 'COMPARE_CONTRACT_VERSIONS', documentId: doc.id },
          } satisfies CivicLawAgentResponse;
        }

        const comparison = VersionDiffEngine.compareVersions(prev, curr);
        const seenRefs = new Set<string>();
        const citations: GroundedCitation[] = [];
        for (const f of [...comparison.resolvedViolations, ...comparison.newViolations]) {
          for (const ref of f.statutoryViolations) {
            if (!ref || seenRefs.has(ref)) continue;
            seenRefs.add(ref);
            citations.push({ fullReference: ref, article: '', docNumber: '', isVerified: true });
          }
        }

        const lines: string[] = [
          `### 📊 So Sánh Phiên Bản Hợp Đồng: ${doc.title}`,
          comparison.summary,
          '',
          `- ✅ **Rủi ro đã khắc phục (${comparison.resolvedViolations.length}):** ${
            comparison.resolvedViolations.length > 0
              ? comparison.resolvedViolations.map((r) => r.clauseTitle).join(', ')
              : 'Không có'
          }`,
          `- ⚠️ **Rủi ro mới phát sinh (${comparison.newViolations.length}):** ${
            comparison.newViolations.length > 0
              ? comparison.newViolations.map((r) => `${r.clauseTitle} (${r.riskLevel})`).join(', ')
              : 'Không có'
          }`,
        ];

        return {
          answer: lines.join('\n'),
          isGrounded: true,
          confidenceScore: 0.96,
          citations,
          verifiedSources: [],
          fallbackTriggered: false,
          metadata: {
            agentMode: 'COMPARE_CONTRACT_VERSIONS',
            documentId: doc.id,
            comparison,
          },
        } satisfies CivicLawAgentResponse;
      },
    });
  }

  /**
   * Viết lại truy vấn đời thường sang thuật ngữ pháp luật chuẩn (Hermes-style Query Rewrite)
   */
  private async rewriteQueryForLegalSearch(query: string, failureHint?: string): Promise<string | null> {
    if (!this.llmProvider) return null;
    try {
      const hintLine = failureHint ? `\nLƯU Ý VÒNG TRƯỚC: ${failureHint}` : '';
      const prompt = `${this.config.queryRewritePromptTemplate}${hintLine}

CÂU NÓI CỦA NGƯỜI DÙNG:
"${query}"

TRUY VẤN THUẬT NGỮ PHÁP LUẬT:`;
      const result = await this.llmProvider.generate(prompt, {
        temperature: 0.1,
        maxOutputTokens: 100,
      });
      const rewritten = (result.text || '')
        .replace(/^["'\s]+|["'\s]+$/g, '')
        .replace(/^(Truy vấn|Từ khóa):\s*/i, '')
        .trim();
      return rewritten.length >= 3 ? rewritten : null;
    } catch {
      return null;
    }
  }

  /**
   * Bước 1 của ReAct: Suy luận và ra quyết định hành động (Reason & Decide)
   */
  private decideAction(
    query: string,
    explicitDomain?: string,
    rawUserQuery?: string,
    allowContractTools = true
  ): AgentDecision {
    const trimmed = (query || '').trim();
    const auditCandidate = (rawUserQuery || trimmed).trim();

    // 0a. Kiểm tra Yêu cầu so sánh phiên bản hợp đồng theo documentId
    const compareReq = allowContractTools ? extractContractCompareInput(auditCandidate) : null;
    if (compareReq) {
      return {
        thought: `Phát hiện yêu cầu so sánh biến thiên phiên bản hợp đồng (mã: ${compareReq.documentId}). Kích hoạt công cụ compare_contract_versions.`,
        action: 'compare_contract_versions',
        actionInput: compareReq,
        confidence: 0.97,
        isExploratory: false,
      };
    }

    // 0b. Kiểm tra Yêu cầu rà soát điều khoản hợp đồng ngay trong Chat
    if (allowContractTools && isContractClauseAuditRequest(auditCandidate)) {
      return {
        thought:
          'Phát hiện yêu cầu thẩm định điều khoản hợp đồng cụ thể. Kích hoạt công cụ audit_contract_clause trên nguyên văn đầu vào.',
        action: 'audit_contract_clause',
        actionInput: { clauseText: auditCandidate },
        confidence: 0.97,
        isExploratory: false,
      };
    }

    // 1. Kiểm tra Ngoài phạm vi 7 văn bản luật / 6 lĩnh vực (Out of Scope Check)
    const outOfScope = isOutOfScopeDomain(trimmed);
    if (outOfScope.isOutOfScope) {
      return {
        thought: `Câu hỏi phát hiện chủ đề '${outOfScope.detectedTopic || 'ngoài cơ sở dữ liệu'}' nằm ngoài phạm vi 7 văn bản luật thuộc 6 lĩnh vực của CivicLaw AI. Kích hoạt honest_fallback để phản hồi minh bạch, từ chối ảo giác.`,
        action: 'honest_fallback',
        actionInput: { query: trimmed, detectedTopic: outOfScope.detectedTopic },
        confidence: 0.99,
        isExploratory: false,
      };
    }

    // 1b. Kiểm tra yêu cầu chuyển sang tìm hiểu ý khác (chưa nêu chủ đề cụ thể)
    if (isOpenTopicSwitchRequest(trimmed)) {
      return {
        thought: 'Người dùng muốn chuyển sang tìm hiểu ý/chủ đề khác. Kích hoạt direct_clarification để gợi ý nhanh các lĩnh vực.',
        action: 'direct_clarification',
        actionInput: { query: trimmed },
        confidence: 0.95,
        isExploratory: true,
      };
    }

    // 2. Kiểm tra Câu hỏi khám phá / tổng quan lĩnh vực (Exploratory Domain Check)
    if (this.config.enableExploratoryLandscape) {
      const exploratory = detectExploratoryDomain(trimmed);
      if (exploratory) {
        return {
          thought: `Phát hiện câu hỏi mang tính chất khám phá / định hướng tổng quan về lĩnh vực '${exploratory.domain}'. Kích hoạt công cụ domain_landscape để tổng hợp bản đồ pháp lý và gợi ý chủ đề tương tác.`,
          action: 'domain_landscape',
          actionInput: { domain: exploratory.domain },
          confidence: exploratory.confidence,
          domain: exploratory.domain,
          isExploratory: true,
        };
      }
    }

    // 3. Mặc định: Câu hỏi tra cứu điều khoản, hành vi vi phạm hoặc chế tài cụ thể
    let targetDomain: LegalDomain | undefined = undefined;
    if (explicitDomain) {
      const landscape = getDomainLandscape(explicitDomain);
      if (landscape) targetDomain = landscape.domain;
    }

    return {
      thought: `Câu hỏi mang tính chất tra cứu vi phạm hoặc tình huống pháp lý cụ thể. Kích hoạt công cụ search_legal_code (RAG) để truy xuất điều khoản và trích dẫn căn cứ chính thống.`,
      action: 'search_legal_code',
      actionInput: {
        query: trimmed,
        domain: targetDomain,
      },
      confidence: 0.95,
      domain: targetDomain,
      isExploratory: false,
    };
  }

  private async executeMultiQuerySearch(
    subQueries: string[],
    decision: AgentDecision,
    searchTool: AgentTool,
    baseInput: Record<string, any>,
    thoughtTrace: string[],
    emitProgress: (phase: string, message: string) => void
  ): Promise<CivicLawAgentResponse> {
    emitProgress('DECOMPOSING', `Tách câu hỏi đa ý thành ${subQueries.length} truy vấn con...`);
    thoughtTrace.push(`[Decomposition] Sub-queries (${subQueries.length}): ${subQueries.join(' | ')}`);
    emitProgress('TOOL_CALL', `Đang tra cứu song song ${subQueries.length} nhánh quy định pháp luật...`);

    const subResults: CivicLawAgentResponse[] = await Promise.all(
      subQueries.map((sq) =>
        searchTool.execute({
          ...baseInput,
          query: sq,
          rawUserQuery: sq,
          skipGapRecording: true,
        })
      )
    );

    const citationMap = new Map<string, GroundedCitation>();
    const sourceMap = new Map<string, LegalChunk>();
    let confidenceSum = 0;

    for (const sr of subResults) {
      confidenceSum += sr.confidenceScore || 0;
      for (const c of sr.citations || []) {
        if (!citationMap.has(c.fullReference)) {
          citationMap.set(c.fullReference, c);
        }
      }
      for (const s of sr.verifiedSources || []) {
        const key = s.id || s.fullReference;
        if (!sourceMap.has(key)) {
          sourceMap.set(key, s);
        }
      }
    }

    const mergedCitations = Array.from(citationMap.values());
    const mergedSources = Array.from(sourceMap.values());
    const anyGrounded = subResults.some((r) => !r.fallbackTriggered && r.isGrounded);

    if (!anyGrounded && mergedCitations.length === 0 && mergedSources.length === 0) {
      emitProgress('SYNTHESIZING', 'Chưa tìm thấy căn cứ khớp; đang ghi nhận khoảng trống tri thức...');
      const fallbackRes: CivicLawAgentResponse = await searchTool.execute({
        ...baseInput,
        skipGapRecording: false,
      });
      thoughtTrace.push(
        `[Iteration 1] Observation: Hoàn tất tra cứu đa ý (${subQueries.length} nhánh) - không có nhánh nào đạt ngưỡng.`
      );
      return {
        ...fallbackRes,
        domain: fallbackRes.domain || decision.domain,
        decision,
        thoughtTrace,
        metadata: {
          ...(fallbackRes.metadata || {}),
          agentMode: 'MULTI_QUERY_SYNTHESIS',
          subQueries,
        },
      };
    }

    emitProgress('SYNTHESIZING', 'Đang tổng hợp căn cứ pháp luật cho từng vế câu hỏi...');
    thoughtTrace.push(
      `[Iteration 1] Observation: Hoàn tất tra cứu đa ý (${subQueries.length} nhánh).`
    );

    // Bộ kiểm chứng coi "không có trích dẫn" là hợp lệ, nên vế như vậy cũng phải tính là thiếu căn cứ
    const isUnverified = (r: CivicLawAgentResponse) =>
      !r.fallbackTriggered && (!r.isGrounded || !r.citations?.length);

    const structuredAnswer = subResults
      .map((r, i) => {
        // Guard: không lọt văn bản LLM chưa xác thực
        const safeSubAnswer = isUnverified(r)
          ? 'Chưa đủ căn cứ pháp lý xác thực (không có trích dẫn khớp nguồn văn bản) cho nhánh câu hỏi này.'
          : r.answer;
        // Không in vế câu hỏi: nó có thể do LLM viết lại, in ra sẽ trông như nội dung có căn cứ
        return `### Vế ${i + 1}\n${safeSubAnswer}`;
      })
      .join('\n\n');

    let finalAnswer = structuredAnswer;
    let finalCitations = mergedCitations;
    const hasUngroundedSubResult = subResults.some(isUnverified);

    const activeSynthesisLlm = this.synthesisLlmProvider || this.llmProvider;
    if (
      activeSynthesisLlm &&
      !subResults.some((r) => r.degradedMode) &&
      mergedSources.length > 0 &&
      mergedCitations.length > 0
    ) {
      try {
        const contextText = mergedSources
          .map((c, idx) => `[NGUỒN ${idx + 1}: ${c.fullReference}]\n${c.content}`)
          .join('\n---\n');
        const synthPrompt =
          `Dựa DUY NHẤT vào các nguồn luật đã xác thực bên dưới, hãy tổng hợp câu trả lời mạch lạc (hoặc bảng so sánh ngắn gọn) giải quyết từng vế sau:\n` +
          `${subQueries.map((sq, i) => `- Vế ${i + 1}: ${sq}`).join('\n')}\n\n` +
          `BẮT BUỘC trích dẫn đích danh từng nguồn trong ngoặc vuông [Điểm... Khoản... Điều... Số hiệu...] và không thêm thông tin ngoài nguồn. ` +
          `Nếu một vế không có dữ liệu trực tiếp trong NGUỒN LUẬT, phải nêu rõ "Chưa tìm thấy căn cứ pháp lý trực tiếp trong cơ sở dữ liệu cho vế này", tuyệt đối KHÔNG suy đoán hoặc lấy mức phạt/quy định của vế khác đắp sang.\n\n` +
          `NGUỒN LUẬT:\n${contextText}`;
        const synthResult = await activeSynthesisLlm.generate(synthPrompt, {
          temperature: SYNTHESIS_LLM_TEMPERATURE,
        });
        const check = this.citationVerifier.verify(synthResult.text, mergedSources);
        if (check.isValid && check.verifiedCitations.length > 0) {
          finalAnswer = synthResult.text;
          finalCitations = check.verifiedCitations;
        }
      } catch {
        // Fallback giữ nguyên câu tổng hợp an toàn theo từng vế ở trên
      }
    }

    const usedStructuredFallback = finalAnswer === structuredAnswer;
    const finalIsGrounded = usedStructuredFallback
      ? finalCitations.length > 0 && !hasUngroundedSubResult
      : finalCitations.length > 0;

    return {
      answer: finalAnswer,
      isGrounded: finalIsGrounded,
      confidenceScore: Number((confidenceSum / subResults.length).toFixed(2)),
      citations: finalCitations,
      verifiedSources: mergedSources,
      fallbackTriggered: !anyGrounded,
      degradedMode: subResults.some((r) => r.degradedMode),
      domain: decision.domain,
      decision,
      thoughtTrace,
      metadata: {
        agentMode: 'MULTI_QUERY_SYNTHESIS',
        subQueries,
      },
    };
  }

  /**
   * Xử lý một yêu cầu hỏi đáp pháp lý qua chu trình ReAct có giới hạn (Bounded ReAct)
   */
  async process(request: CivicLawAgentRequest): Promise<CivicLawAgentResponse> {
    const { query, domain, confidenceThreshold, persona, rawUserQuery, history, onProgress, allowContractTools } = request;
    const emitProgress = (phase: string, message: string) => {
      onProgress?.({ phase, message });
    };

    if (!query || !query.trim()) {
      throw new Error('Câu hỏi của người dùng không được để trống.');
    }

    const thoughtTrace: string[] = [];
    let currentIteration = 0;
    const maxIterations = this.config.maxIterations;
    let activeQuery = query.trim();
    let hasRetriedQueryRewrite = false;

    while (currentIteration < maxIterations) {
      currentIteration++;

      // 1. Suy luận ReAct (Reasoning / Thought)
      emitProgress('ROUTING', `Vòng ${currentIteration}: Đang định tuyến công cụ pháp lý phù hợp...`);
      const decision = this.decideAction(
        activeQuery,
        domain,
        currentIteration === 1 ? rawUserQuery : undefined,
        allowContractTools
      );
      thoughtTrace.push(`[Iteration ${currentIteration}] Thought: ${decision.thought}`);
      thoughtTrace.push(`[Iteration ${currentIteration}] Action: ${decision.action}`);

      // 2. Tìm công cụ tương ứng
      const tool = this.tools.get(decision.action);
      if (!tool) {
        throw new Error(`Công cụ không tồn tại: ${decision.action}`);
      }

      // 3. Thực thi công cụ (Action Execution / Observation)
      try {
        const canRetryAfterThisIteration =
          decision.action === 'search_legal_code' &&
          !hasRetriedQueryRewrite &&
          this.config.enableQueryRewriteRetry &&
          Boolean(this.llmProvider) &&
          currentIteration < maxIterations;

        const toolInput = {
          ...decision.actionInput,
          confidenceThreshold: confidenceThreshold ?? this.config.confidenceThreshold,
          persona,
          rawUserQuery: rawUserQuery || query,
          history,
          skipGapRecording: canRetryAfterThisIteration,
        };

        // Bounded Multi-Query Decomposition (chỉ ở Vòng 1 cho search_legal_code)
        if (
          decision.action === 'search_legal_code' &&
          currentIteration === 1 &&
          this.config.enableMultiQueryDecomposition &&
          this.config.maxSubQueries >= 2
        ) {
          const subQueries = decomposeMultiIntentQuery(activeQuery, this.config.maxSubQueries);
          if (subQueries.length >= 2) {
            return await this.executeMultiQuerySearch(
              subQueries,
              decision,
              tool,
              toolInput,
              thoughtTrace,
              emitProgress
            );
          }
        }

        emitProgress('TOOL_CALL', `Đang thực thi công cụ ${decision.action}...`);
        const result: CivicLawAgentResponse = await tool.execute(toolInput);
        thoughtTrace.push(`[Iteration ${currentIteration}] Observation: Hoàn tất thực thi công cụ ${decision.action}.`);

        // Cơ chế Hermes-style Query Rewrite Retry:
        // Kích hoạt khi Vòng 1 dưới ngưỡng fallback HOẶC tìm trúng điều khoản lệch ý khiến LLM trả về 0 trích dẫn hợp lệ (không phải lỗi bịa citation)
        const hasNoVerifiedCitations =
          result.metadata?.agentMode === 'SEARCH_LEGAL_CODE' &&
          !result.degradedMode &&
          (!result.unverifiedCitations || result.unverifiedCitations.length === 0) &&
          (!result.citations || result.citations.length === 0);

        if (
          decision.action === 'search_legal_code' &&
          !hasRetriedQueryRewrite &&
          this.config.enableQueryRewriteRetry &&
          this.llmProvider &&
          currentIteration < maxIterations &&
          ((result.fallbackTriggered && !result.isGrounded) || hasNoVerifiedCitations)
        ) {
          hasRetriedQueryRewrite = true;
          emitProgress(
            'RETRY_REWRITE',
            'Kết quả vòng 1 chưa đủ căn cứ, đang chuẩn hóa thuật ngữ pháp luật để tìm lại...'
          );
          const failureHint = result.fallbackTriggered
            ? 'Truy vấn trước không đạt ngưỡng điểm khớp; hãy bỏ từ đệm và đổi sang cụm từ khóa quy phạm cô đọng hơn.'
            : 'Truy vấn trước tìm ra điều khoản nhưng chưa đúng hành vi người dùng hỏi; hãy đổi sang thuật ngữ văn bản luật chính xác.';
          const rewritten = await this.rewriteQueryForLegalSearch(activeQuery, failureHint);
          if (rewritten && rewritten.toLowerCase() !== activeQuery.toLowerCase()) {
            thoughtTrace.push(
              `[Iteration ${currentIteration}] Query Rewrite: Kết quả vòng 1 chưa đủ căn cứ, viết lại truy vấn thành "${rewritten}" để tìm lại.`
            );
            activeQuery = rewritten;
            continue;
          }
          // Nếu rewrite lỗi (429/null) hoặc trả về trùng query cũ và Vòng 1 đã bỏ qua gap recording -> ghi gap ngay để không mất dữ liệu
          if (canRetryAfterThisIteration && result.fallbackTriggered && !result.isGrounded) {
            await tool.execute({ ...toolInput, skipGapRecording: false });
          }
        }

        emitProgress('SYNTHESIZING', 'Đang hoàn tất câu trả lời & xác thực trích dẫn...');
        // Đính kèm thông tin quyết định và chuỗi suy luận ReAct
        return {
          ...result,
          domain: result.domain || decision.domain,
          decision,
          thoughtTrace,
        };
      } catch (err: unknown) {
        // thoughtTrace và answer đi ra client: chi tiết lỗi chỉ ghi log máy chủ
        console.error(`[CivicLawAgent] Công cụ ${decision.action} lỗi:`, err);
        thoughtTrace.push(`[Iteration ${currentIteration}] Tool Error: công cụ ${decision.action} gặp sự cố.`);

        // Fallback an toàn nếu công cụ gặp lỗi
        if (currentIteration >= maxIterations) {
          return {
            answer: 'Hệ thống gặp sự cố trong quá trình xử lý công cụ.',
            isGrounded: false,
            confidenceScore: 0,
            citations: [],
            verifiedSources: [],
            fallbackTriggered: true,
            decision,
            thoughtTrace,
          };
        }
      }
    }

    // Bounded fallback nếu vượt quá số vòng lặp tối đa
    return {
      answer: 'Hệ thống đã đạt giới hạn vòng lặp suy luận tối đa.',
      isGrounded: false,
      confidenceScore: 0,
      citations: [],
      verifiedSources: [],
      fallbackTriggered: true,
      thoughtTrace,
    };
  }

  /**
   * Alias tương thích với IRagPipeline.query
   */
  async query(request: CivicLawAgentRequest): Promise<CivicLawAgentResponse> {
    return this.process(request);
  }

  /** Cập nhật ngưỡng tin cậy khi nạp lại cấu hình, không cần khởi động lại */
  setConfidenceThreshold(value: number): void {
    this.config.confidenceThreshold = value;
  }

  /**
   * Tạo phản hồi tìm kiếm ngoại tuyến khi không có RAG pipeline (cho Mock/Testing)
   */
  private createOfflineSearchFallback(query: string, domain?: string): CivicLawAgentResponse {
    const isTraffic = /vượt\s+đèn\s+đỏ|mũ\s+bảo\s+hiểm|nồng\s+độ\s+cồn|tốc\s+độ/i.test(query);

    if (isTraffic) {
      return {
        answer: `Căn cứ Điểm đ Khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP, hành vi không chấp hành hiệu lệnh của đèn tín hiệu giao thông (vượt đèn đỏ) đối với người điều khiển xe mô tô, xe gắn máy bị phạt tiền từ 800.000 đồng đến 1.000.000 đồng và bị trừ 02 điểm giấy phép lái xe.`,
        isGrounded: true,
        confidenceScore: 0.95,
        citations: [
          {
            fullReference: 'Điểm đ Khoản 3 Điều 6 Nghị định 168/2024/NĐ-CP',
            article: 'Điều 6',
            clause: 'Khoản 3',
            point: 'Điểm đ',
            docNumber: '168/2024/NĐ-CP',
            isVerified: true,
          },
        ],
        verifiedSources: [],
        fallbackTriggered: false,
        domain: 'TRAFFIC',
      };
    }

    return {
      answer: `CivicLaw AI đã tiếp nhận câu hỏi: "${query}". Vui lòng cung cấp thêm thông tin chi tiết để hỗ trợ tra cứu chính xác.`,
      isGrounded: false,
      confidenceScore: 0.5,
      citations: [],
      verifiedSources: [],
      fallbackTriggered: true,
      domain: (domain as LegalDomain) || undefined,
    };
  }

  /**
   * Lấy danh sách công cụ đã đăng ký
   */
  getRegisteredTools(): AgentTool[] {
    return Array.from(this.tools.values());
  }
}
