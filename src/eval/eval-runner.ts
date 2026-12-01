import { ContractAuditorAgent } from '../contract/contract-auditor-agent.js';
import { RiskLevel } from '../contract/types.js';
import { ILegalRetriever, IRagPipeline } from '../rag/types.js';
import { LegalSearchEngine } from '../search/engine.js';
import {
  DEFAULT_GOLDEN_CONTRACT_CASES,
  DEFAULT_GOLDEN_RETRIEVAL_CASES,
  DEFAULT_GOLDEN_SYNONYM_CASES,
} from './golden-dataset.js';
import {
  ContractCaseResult,
  DEFAULT_EVAL_OPTIONS,
  DEFAULT_EVAL_THRESHOLDS,
  EvalReport,
  EvalRunnerOptions,
  EvalThresholds,
  LiveRagCaseResult,
  RetrievalCaseResult,
} from './types.js';

function isRisky(level: RiskLevel): boolean {
  return level === 'RED_ILLEGAL' || level === 'YELLOW_WARNING';
}

const RISK_PRIORITY: Record<RiskLevel, number> = {
  RED_ILLEGAL: 3,
  YELLOW_WARNING: 2,
  GREEN_SAFE: 1,
};

function matchesArticleHint(chunkArticle: string, fullReference: string, hint: string): boolean {
  const trimmed = hint.trim();
  if (!trimmed) return true;
  if (chunkArticle.trim().toLowerCase() === trimmed.toLowerCase()) return true;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryRegex = new RegExp(`(?:^|[\\s.,;(])${escaped}(?!\\d)`, 'i');
  return boundaryRegex.test(chunkArticle) || boundaryRegex.test(fullReference);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface EvalRunnerDependencies {
  searchEngine: LegalSearchEngine;
  hybridRetriever?: ILegalRetriever;
  contractAuditor?: ContractAuditorAgent;
  ragPipeline?: IRagPipeline;
}

/**
 * Golden Eval Harness: Chấm điểm định lượng Retrieval, Contract Audit và Live RAG (có throttle)
 */
export class EvalRunner {
  private searchEngine: LegalSearchEngine;
  private hybridRetriever?: ILegalRetriever;
  private contractAuditor: ContractAuditorAgent;
  private ragPipeline?: IRagPipeline;

  constructor(deps: EvalRunnerDependencies) {
    this.searchEngine = deps.searchEngine;
    this.hybridRetriever = deps.hybridRetriever;
    this.contractAuditor = deps.contractAuditor || new ContractAuditorAgent();
    this.ragPipeline = deps.ragPipeline;
  }

  async run(options?: EvalRunnerOptions): Promise<EvalReport> {
    const topK = options?.topK ?? DEFAULT_EVAL_OPTIONS.topK;
    const confidenceThreshold = options?.confidenceThreshold ?? DEFAULT_EVAL_OPTIONS.confidenceThreshold;
    const includeLiveRag = options?.includeLiveRag ?? DEFAULT_EVAL_OPTIONS.includeLiveRag;
    const throttleMs = options?.throttleMs ?? DEFAULT_EVAL_OPTIONS.throttleMs;
    const liveCaseLimit = options?.liveCaseLimit ?? DEFAULT_EVAL_OPTIONS.liveCaseLimit;
    const retrievalCases = options?.retrievalCases ?? DEFAULT_GOLDEN_RETRIEVAL_CASES;
    const contractCases = options?.contractCases ?? DEFAULT_GOLDEN_CONTRACT_CASES;
    const thresholds: EvalThresholds = {
      ...DEFAULT_EVAL_THRESHOLDS,
      ...(options?.thresholds || {}),
    };

    // 1. Đánh giá Hybrid Retrieval (Offline, 0 LLM calls)
    const retrievalResults: RetrievalCaseResult[] = [];
    let inScopeCount = 0;
    let outOfScopeCount = 0;
    let inScopeHits = 0;
    let mrrSum = 0;
    let oosPasses = 0;

    for (const c of retrievalCases) {
      const searchOut = this.searchEngine.search(c.query, {
        limit: topK,
        domain: c.domain,
        confidenceThreshold,
        skipGapLogging: true,
      });
      const topScore = searchOut.topScore ?? searchOut.results[0]?.score ?? 0;
      const topReference = searchOut.results[0]?.chunk.fullReference;

      if (c.expectNoMatch) {
        outOfScopeCount++;
        const passed = !searchOut.isFound && (searchOut.results.length === 0 || topScore < confidenceThreshold);
        if (passed) oosPasses++;
        retrievalResults.push({
          id: c.id,
          query: c.query,
          passed,
          matchedRank: null,
          topScore,
          topReference,
        });
        continue;
      }

      inScopeCount++;
      let matchedRank: number | null = null;
      for (let idx = 0; idx < searchOut.results.length; idx++) {
        const chunk = searchOut.results[idx].chunk;
        const docOk =
          !c.expectedDocNumbers ||
          c.expectedDocNumbers.length === 0 ||
          c.expectedDocNumbers.includes(chunk.docNumber);
        const artOk =
          !c.expectedArticleHints ||
          c.expectedArticleHints.length === 0 ||
          c.expectedArticleHints.some((hint) =>
            matchesArticleHint(chunk.article, chunk.fullReference, hint)
          );
        if (docOk && artOk) {
          matchedRank = idx + 1;
          break;
        }
      }

      const passed = matchedRank !== null && topScore >= confidenceThreshold;
      if (matchedRank !== null) {
        inScopeHits++;
        mrrSum += 1 / matchedRank;
      }
      retrievalResults.push({
        id: c.id,
        query: c.query,
        passed,
        matchedRank,
        topScore,
        topReference,
      });
    }

    const recallAtK = inScopeCount > 0 ? Number((inScopeHits / inScopeCount).toFixed(4)) : 1;
    const mrr = inScopeCount > 0 ? Number((mrrSum / inScopeCount).toFixed(4)) : 1;
    const outOfScopePassRate = outOfScopeCount > 0 ? Number((oosPasses / outOfScopeCount).toFixed(4)) : 1;

    // 2. Đánh giá Contract Audit Precision & Recall (Offline rule engine)
    const contractResults: ContractCaseResult[] = [];
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let exactMatches = 0;

    for (const cc of contractCases) {
      const report = await this.contractAuditor.auditContract(cc.clauseText, cc.category);
      let actualRiskLevel: RiskLevel = 'GREEN_SAFE';
      for (const f of report.findings) {
        if (RISK_PRIORITY[f.riskLevel] > RISK_PRIORITY[actualRiskLevel]) {
          actualRiskLevel = f.riskLevel;
        }
      }
      const expectedRisky = isRisky(cc.expectedRiskLevel);
      const actualRisky = isRisky(actualRiskLevel);

      if (expectedRisky && actualRisky) tp++;
      else if (!expectedRisky && actualRisky) fp++;
      else if (expectedRisky && !actualRisky) fn++;

      const allCitations = report.findings.flatMap((f) => f.statutoryViolations || []);
      const citationOk =
        !cc.expectedCitationIncludes ||
        allCitations.some((v) => v.includes(cc.expectedCitationIncludes!));
      const passed = actualRiskLevel === cc.expectedRiskLevel && citationOk;
      if (passed) exactMatches++;

      contractResults.push({
        id: cc.id,
        category: cc.category,
        expectedRiskLevel: cc.expectedRiskLevel,
        actualRiskLevel,
        passed,
      });
    }

    const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(4)) : 1;
    const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 1;
    const exactAccuracy =
      contractCases.length > 0 ? Number((exactMatches / contractCases.length).toFixed(4)) : 1;

    // 3. Tùy chọn đánh giá nhánh Semantic Hybrid (Synonymous Queries)
    let semanticSummary: EvalReport['semanticRetrieval'];
    if (options?.includeSemantic && this.hybridRetriever) {
      const semCases = options.synonymCases ?? DEFAULT_GOLDEN_SYNONYM_CASES;
      const semResults: RetrievalCaseResult[] = [];
      let semHits = 0;
      let semMrrSum = 0;

      for (const sc of semCases) {
        const searchOut = await this.hybridRetriever.search(sc.query, {
          domain: sc.domain,
          limit: topK,
        });
        const topScore = searchOut.topScore ?? searchOut.results[0]?.score ?? 0;
        const topReference = searchOut.results[0]?.chunk.fullReference;

        let matchedRank: number | null = null;
        for (let idx = 0; idx < searchOut.results.length; idx++) {
          const chunk = searchOut.results[idx].chunk;
          const docOk =
            !sc.expectedDocNumbers ||
            sc.expectedDocNumbers.length === 0 ||
            sc.expectedDocNumbers.includes(chunk.docNumber);
          const artOk =
            !sc.expectedArticleHints ||
            sc.expectedArticleHints.length === 0 ||
            sc.expectedArticleHints.some((hint) =>
              matchesArticleHint(chunk.article, chunk.fullReference, hint)
            );
          if (docOk && artOk) {
            matchedRank = idx + 1;
            break;
          }
        }

        const passed = matchedRank !== null && topScore >= confidenceThreshold;
        if (matchedRank !== null) {
          semHits++;
          semMrrSum += 1 / matchedRank;
        }
        semResults.push({
          id: sc.id,
          query: sc.query,
          passed,
          matchedRank,
          topScore,
          topReference,
        });
      }

      semanticSummary = {
        totalInScope: semCases.length,
        recallAtK: semCases.length > 0 ? Number((semHits / semCases.length).toFixed(4)) : 1,
        mrr: semCases.length > 0 ? Number((semMrrSum / semCases.length).toFixed(4)) : 1,
        cases: semResults,
      };
    }

    // 4. Tùy chọn đánh giá Live RAG có throttle chống nghẽn RPM Free Tier
    let liveRagSummary: EvalReport['liveRag'];
    if (includeLiveRag && this.ragPipeline) {
      const liveCases = retrievalCases.slice(0, liveCaseLimit);
      const liveResults: LiveRagCaseResult[] = [];
      for (let i = 0; i < liveCases.length; i++) {
        if (i > 0 && throttleMs > 0) {
          await sleep(throttleMs);
        }
        const lc = liveCases[i];
        const t0 = Date.now();
        const ragRes = await this.ragPipeline.query({
          query: lc.query,
          domain: lc.domain,
          confidenceThreshold,
          skipGapRecording: true,
        });
        liveResults.push({
          id: lc.id,
          query: lc.query,
          isGrounded: ragRes.isGrounded,
          degradedMode: Boolean(ragRes.degradedMode),
          fallbackTriggered: ragRes.fallbackTriggered,
          latencyMs: Date.now() - t0,
        });
      }

      const inScopeLive = liveResults.filter(
        (r, idx) => !liveCases[idx].expectNoMatch
      );
      const groundedCount = inScopeLive.filter((r) => r.isGrounded).length;
      const degradedCount = liveResults.filter((r) => r.degradedMode).length;
      const totalLatency = liveResults.reduce((acc, r) => acc + r.latencyMs, 0);

      liveRagSummary = {
        total: liveResults.length,
        groundedRate:
          inScopeLive.length > 0 ? Number((groundedCount / inScopeLive.length).toFixed(4)) : 1,
        degradedRate:
          liveResults.length > 0 ? Number((degradedCount / liveResults.length).toFixed(4)) : 0,
        avgLatencyMs:
          liveResults.length > 0 ? Math.round(totalLatency / liveResults.length) : 0,
        cases: liveResults,
      };
    }

    // 4. Kiểm tra ngưỡng chất lượng
    const thresholdFailures: string[] = [];
    if (recallAtK < thresholds.minRecallAtK) {
      thresholdFailures.push(`Recall@${topK} = ${recallAtK} < ${thresholds.minRecallAtK}`);
    }
    if (mrr < thresholds.minMrr) {
      thresholdFailures.push(`MRR = ${mrr} < ${thresholds.minMrr}`);
    }
    if (outOfScopePassRate < thresholds.minOutOfScopePassRate) {
      thresholdFailures.push(
        `OutOfScopePassRate = ${outOfScopePassRate} < ${thresholds.minOutOfScopePassRate}`
      );
    }
    if (precision < thresholds.minContractPrecision) {
      thresholdFailures.push(`ContractPrecision = ${precision} < ${thresholds.minContractPrecision}`);
    }
    if (recall < thresholds.minContractRecall) {
      thresholdFailures.push(`ContractRecall = ${recall} < ${thresholds.minContractRecall}`);
    }

    return {
      timestamp: new Date().toISOString(),
      mode: includeLiveRag && this.ragPipeline ? 'LIVE' : 'OFFLINE',
      retrieval: {
        totalInScope: inScopeCount,
        totalOutOfScope: outOfScopeCount,
        recallAtK,
        mrr,
        outOfScopePassRate,
        cases: retrievalResults,
      },
      contractAudit: {
        total: contractCases.length,
        exactAccuracy,
        precision,
        recall,
        cases: contractResults,
      },
      semanticRetrieval: semanticSummary,
      liveRag: liveRagSummary,
      passedThresholds: thresholdFailures.length === 0,
      thresholdFailures,
    };
  }
}
