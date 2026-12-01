import 'dotenv/config';
import { LegalSearchEngine } from '../dist/search/engine.js';
import { HybridLegalRetriever } from '../dist/search/hybrid-retriever.js';
import { ContractAuditorAgent } from '../dist/contract/contract-auditor-agent.js';
import { EvalRunner } from '../dist/eval/eval-runner.js';
import {
  GroundedRagPipeline,
  createRetrieverFromSearchEngine,
} from '../dist/rag/pipeline.js';
import { ModelRegistry } from '../dist/rag/model-registry.js';
import { GeminiEmbeddingProvider } from '../dist/rag/gemini-embedding-provider.js';
import { RegexCitationVerifier } from '../dist/rag/citation-verifier.js';
import { getSupabaseClient } from '../dist/storage/supabase-client.js';
import { SupabaseLegalRepository } from '../dist/storage/supabase-legal-repo.js';
import { readAllProcessedChunks } from './upload-chunks-to-supabase.mjs';

async function main() {
  const isLive = process.argv.includes('--live');
  const includeSemantic = process.argv.includes('--semantic');
  const chunks = await readAllProcessedChunks();
  const searchEngine = new LegalSearchEngine(chunks);
  const contractAuditor = new ContractAuditorAgent();

  let hybridRetriever;
  if (includeSemantic && process.env.GEMINI_API_KEY) {
    const supabase = getSupabaseClient();
    if (supabase) {
      hybridRetriever = new HybridLegalRetriever(
        searchEngine,
        new SupabaseLegalRepository(supabase),
        new GeminiEmbeddingProvider({ apiKey: process.env.GEMINI_API_KEY })
      );
    }
  }

  let ragPipeline;
  if (isLive) {
    const registry = new ModelRegistry({
      apiKey: process.env.GEMINI_API_KEY,
    });
    ragPipeline = new GroundedRagPipeline(
      hybridRetriever || createRetrieverFromSearchEngine(searchEngine),
      { recordQuery: async () => null },
      registry.getProvider('RAG_SYNTHESIS'),
      new RegexCitationVerifier()
    );
  }

  const runner = new EvalRunner({
    searchEngine,
    hybridRetriever,
    contractAuditor,
    ragPipeline,
  });

  const report = await runner.run({
    includeLiveRag: isLive,
    includeSemantic,
  });

  console.log(`\n=== CivicLaw AI Golden Eval (${report.mode}) ===`);
  console.log(`Chunks loaded: ${chunks.length}`);
  console.log(
    `Retrieval: Recall@K=${report.retrieval.recallAtK} | MRR=${report.retrieval.mrr} | OOS=${report.retrieval.outOfScopePassRate} (${report.retrieval.totalInScope} in-scope, ${report.retrieval.totalOutOfScope} OOS)`
  );
  if (report.semanticRetrieval) {
    console.log(
      `Semantic Synonym Retrieval: Recall@K=${report.semanticRetrieval.recallAtK} | MRR=${report.semanticRetrieval.mrr} (${report.semanticRetrieval.totalInScope} synonym cases)`
    );
  }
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
