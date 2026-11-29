import 'dotenv/config';
import { LegalSearchEngine } from '../dist/search/engine.js';
import { ContractAuditorAgent } from '../dist/contract/contract-auditor-agent.js';
import { EvalRunner } from '../dist/eval/eval-runner.js';
import {
  GroundedRagPipeline,
  createRetrieverFromSearchEngine,
} from '../dist/rag/pipeline.js';
import { GeminiLlmProvider } from '../dist/rag/gemini-llm-provider.js';
import { RegexCitationVerifier } from '../dist/rag/citation-verifier.js';
import { readAllProcessedChunks } from './upload-chunks-to-supabase.mjs';

async function main() {
  const isLive = process.argv.includes('--live');
  const chunks = await readAllProcessedChunks();
  const searchEngine = new LegalSearchEngine(chunks);
  const contractAuditor = new ContractAuditorAgent();

  let ragPipeline;
  if (isLive) {
    const llmProvider = new GeminiLlmProvider({
      apiKey: process.env.GEMINI_API_KEY,
      modelName: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      fallbackModel: process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.8-flash',
    });
    ragPipeline = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(searchEngine),
      { recordQuery: async () => null },
      llmProvider,
      new RegexCitationVerifier()
    );
  }

  const runner = new EvalRunner({
    searchEngine,
    contractAuditor,
    ragPipeline,
  });

  const report = await runner.run({
    includeLiveRag: isLive,
  });

  console.log(`\n=== CivicLaw AI Golden Eval (${report.mode}) ===`);
  console.log(`Chunks loaded: ${chunks.length}`);
  console.log(
    `Retrieval: Recall@K=${report.retrieval.recallAtK} | MRR=${report.retrieval.mrr} | OOS=${report.retrieval.outOfScopePassRate} (${report.retrieval.totalInScope} in-scope, ${report.retrieval.totalOutOfScope} OOS)`
  );
  console.log(
    `Contract Audit: Precision=${report.contractAudit.precision} | Recall=${report.contractAudit.recall} | Exact=${report.contractAudit.exactAccuracy} (${report.contractAudit.total} cases)`
  );
  if (report.liveRag) {
    console.log(
      `Live RAG: Grounded=${report.liveRag.groundedRate} | Degraded=${report.liveRag.degradedRate} | AvgLatency=${report.liveRag.avgLatencyMs}ms (${report.liveRag.total} cases)`
    );
  }

  if (!report.passedThresholds) {
    const failedRet = report.retrieval.cases.filter((c) => !c.passed).map((c) => c.id);
    const failedCon = report.contractAudit.cases.filter((c) => !c.passed).map((c) => c.id);
    console.error('\n❌ Eval THẤT BẠI các ngưỡng sau:');
    for (const f of report.thresholdFailures) console.error(`  - ${f}`);
    if (failedRet.length > 0) console.error(`  Failed retrieval cases: ${failedRet.join(', ')}`);
    if (failedCon.length > 0) console.error(`  Failed contract cases: ${failedCon.join(', ')}`);
    process.exit(1);
  }

  console.log('\n✅ Golden Eval ĐẠT toàn bộ ngưỡng chất lượng!');
}

main().catch((err) => {
  console.error('❌ Lỗi chạy Golden Eval:', err);
  process.exit(1);
});
