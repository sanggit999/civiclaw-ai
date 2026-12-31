#!/usr/bin/env node
// Spec 045: đo tra cứu lai trên DB thật bằng bộ câu hỏi trong specs/045-local-embedding/eval
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { readAllProcessedChunks } from './upload-chunks-to-supabase.mjs';
import { createEmbeddingSetup } from '../dist/rag/embedding-setup.js';
import { LegalSearchEngine } from '../dist/search/engine.js';
import { HybridLegalRetriever } from '../dist/search/hybrid-retriever.js';
import { SupabaseLegalRepository } from '../dist/storage/supabase-legal-repo.js';

const TOP_K = 5;
const MIN_HITS = 17;

const { inScope, outOfScope } = JSON.parse(
  await readFile(new URL('../specs/045-local-embedding/eval/questions.json', import.meta.url), 'utf8')
);
const setup = createEmbeddingSetup(process.env, () => {
  throw new Error('Bộ đo này dành cho EMBEDDING_PROVIDER=ollama.');
});
const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const engine = new LegalSearchEngine(await readAllProcessedChunks());
const threshold = engine.getConfig().defaultConfidenceThreshold;
const retriever = new HybridLegalRetriever(
  engine,
  new SupabaseLegalRepository(client, setup.matchRpc),
  setup.provider,
  setup.retrieverConfig
);

let hits = 0;
let answerable = 0;
let semantic = 0;
for (const [query, doc, article] of inScope) {
  const out = await retriever.search(query, { limit: TOP_K });
  const found = out.results.some((r) => r.chunk.docNumber.startsWith(doc) && r.chunk.article === article);
  if (out.retrievalMode === 'hybrid_pgvector') semantic += 1;
  if (found) hits += 1;
  if (found && out.topScore >= threshold) answerable += 1;
  if (!found) console.log(`   trượt: ${query}`);
}

const leaked = [];
for (const query of outOfScope) {
  const out = await retriever.search(query, { limit: TOP_K });
  if (out.results.length > 0 && out.topScore >= threshold) leaked.push(`${query} (${out.topScore})`);
}

console.log(`Dùng vector: ${semantic}/${inScope.length} câu`);
console.log(`Đúng trong ${TOP_K} kết quả đầu: ${hits}/${inScope.length} (cần ≥ ${MIN_HITS})`);
console.log(`Đúng và đủ ngưỡng: ${answerable}/${inScope.length}`);
console.log(`Ngoài phạm vi lọt ngưỡng: ${leaked.length}/${outOfScope.length} ${leaked.join('; ')}`);
process.exit(hits >= MIN_HITS && leaked.length === 0 ? 0 : 1);
