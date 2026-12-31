#!/usr/bin/env node
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { readAllProcessedChunks } from './upload-chunks-to-supabase.mjs';
import { GeminiEmbeddingProvider } from '../dist/rag/gemini-embedding-provider.js';
import { createEmbeddingSetup } from '../dist/rag/embedding-setup.js';
import { backfillEmbeddings } from '../dist/storage/embedding-backfill.js';

function getNumericArg(flagPrefix, defaultVal) {
  const hit = process.argv.find((a) => a.startsWith(flagPrefix));
  if (!hit) return defaultVal;
  const val = Number(hit.slice(flagPrefix.length));
  return Number.isFinite(val) && val > 0 ? val : defaultVal;
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const limit = getNumericArg('--limit=', 0);

  const chunks = await readAllProcessedChunks();
  console.log(`📦 Tổng số chunks local: ${chunks.length}`);

  const embedding = createEmbeddingSetup(
    process.env,
    (modelName, dimensions) =>
      new GeminiEmbeddingProvider({
        apiKey: process.env.GEMINI_API_KEY,
        modelName,
        dimensions,
        batchSize: 50,
        maxRetries: 5,
        retryBaseDelayMs: 2000,
      })
  );
  console.log(`🧠 Embedding Model: ${embedding.modelName} (${embedding.dimensions}d) → cột ${embedding.column}`);

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !embedding.provider) {
    console.error('❌ Thiếu SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY hoặc khoá của nhà cung cấp embedding trong .env.');
    process.exit(1);
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (isDryRun) {
    const { count } = await supabase
      .from('legal_chunks')
      .select('id', { count: 'exact', head: true })
      .is(embedding.column, null);
    console.log(`🔍 [DRY RUN] Còn ${count} chunks thiếu vector ở cột ${embedding.column}.`);
    return;
  }

  // Model local không có hạn mức nên không cần nghỉ giữa các lô
  const isLocal = embedding.column === 'embedding_local';
  const startedAt = Date.now();
  const updated = await backfillEmbeddings({
    client: supabase,
    provider: embedding.provider,
    column: embedding.column,
    chunks,
    limit,
    batchSize: Math.min(100, getNumericArg('--batch=', isLocal ? 16 : 50)),
    delayMs: isLocal ? 0 : getNumericArg('--delay=', 500),
    onProgress: (done, total) => {
      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(0);
      console.log(`⏳ Backfill tiến độ: ${done}/${total} (${((done / total) * 100).toFixed(1)}%) • ${elapsedSec}s`);
    },
  });

  console.log(`✅ Hoàn tất backfill ${updated} vector embeddings lên Supabase!`);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  if (/PerDay|requests per day/i.test(msg)) {
    console.warn(
      '⚠️ Đã chạm giới hạn Free Tier Embedding theo ngày (1.000 requests/ngày). Tiến độ trước đó đã được lưu an toàn trên Supabase; hãy chạy lại `npm run backfill:embeddings` khi quota reset để nạp tiếp phần còn lại.'
    );
    process.exit(0);
  }
  console.error('❌ Backfill thất bại:', err);
  process.exit(1);
});
