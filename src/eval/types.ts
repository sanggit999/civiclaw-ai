import { ContractCategory, RiskLevel } from '../contract/types.js';

export interface GoldenRetrievalCase {
  id: string;
  query: string;
  domain?: string;
  /** Nếu true: kỳ vọng không đạt ngưỡng tin cậy (câu hỏi ngoài phạm vi DB) */
  expectNoMatch?: boolean;
  /** Số hiệu văn bản kỳ vọng xuất hiện trong top-K (vd: ['168/2024/NĐ-CP']) */
  expectedDocNumbers?: string[];
  /** Gợi ý Điều luật kỳ vọng (vd: ['Điều 7']) */
  expectedArticleHints?: string[];
}

export interface GoldenContractCase {
  id: string;
  category: ContractCategory;
  clauseText: string;
  expectedRiskLevel: RiskLevel;
  expectedCitationIncludes?: string;
}

export interface EvalThresholds {
  minRecallAtK: number;
  minMrr: number;
  minOutOfScopePassRate: number;
  minContractPrecision: number;
  minContractRecall: number;
}

export interface EvalRunnerOptions {
  topK?: number;
  confidenceThreshold?: number;
  includeLiveRag?: boolean;
  includeSemantic?: boolean;
  throttleMs?: number;
  liveCaseLimit?: number;
  retrievalCases?: GoldenRetrievalCase[];
  synonymCases?: GoldenRetrievalCase[];
  contractCases?: GoldenContractCase[];
  thresholds?: Partial<EvalThresholds>;
}

export const DEFAULT_EVAL_THRESHOLDS: EvalThresholds = {
  minRecallAtK: 0.85,
  minMrr: 0.65,
  minOutOfScopePassRate: 0.9,
  minContractPrecision: 0.9,
  minContractRecall: 0.9,
};

export const DEFAULT_EVAL_OPTIONS = {
  topK: 5,
  confidenceThreshold: 0.65,
  includeLiveRag: false,
  throttleMs: 1500,
  liveCaseLimit: 5,
};

export interface RetrievalCaseResult {
  id: string;
  query: string;
  passed: boolean;
  matchedRank: number | null;
  topScore: number;
  topReference?: string;
}

export interface ContractCaseResult {
  id: string;
  category: ContractCategory;
  expectedRiskLevel: RiskLevel;
  actualRiskLevel: RiskLevel;
  passed: boolean;
}

export interface LiveRagCaseResult {
  id: string;
  query: string;
  isGrounded: boolean;
  degradedMode: boolean;
  fallbackTriggered: boolean;
  latencyMs: number;
}

export interface EvalReport {
  timestamp: string;
  mode: 'OFFLINE' | 'LIVE';
  retrieval: {
    totalInScope: number;
    totalOutOfScope: number;
    recallAtK: number;
    mrr: number;
    outOfScopePassRate: number;
    cases: RetrievalCaseResult[];
  };
  contractAudit: {
    total: number;
    exactAccuracy: number;
    precision: number;
    recall: number;
    cases: ContractCaseResult[];
  };
  semanticRetrieval?: {
    totalInScope: number;
    recallAtK: number;
    mrr: number;
    cases: RetrievalCaseResult[];
  };
  liveRag?: {
    total: number;
    groundedRate: number;
    degradedRate: number;
    avgLatencyMs: number;
    cases: LiveRagCaseResult[];
  };
  passedThresholds: boolean;
  thresholdFailures: string[];
}
