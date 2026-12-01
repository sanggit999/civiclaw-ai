#!/usr/bin/env node
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { readAllProcessedChunks } from './upload-chunks-to-supabase.mjs';
import { GeminiEmbeddingProvider } from '../dist/rag/gemini-embedding-provider.js';
import { ModelRegistry } from '../dist/rag/model-registry.js';
import { toSupabaseLegalRow } from '../dist/storage/types.js';

function getNumericArg(flagPrefix, defaultVal) {
  const hit = process.argv.find((a) => a.startsWith(flagPrefix));
  if (!hit) return defaultVal;
  const val = Number(hit.slice(flagPrefix.length));
  return Number.isFinite(val) && val > 0 ? val : defaultVal;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchMissingEmbeddingIds(supabase) {
  const missingIds = new Set();
  const pageSize = 1000;
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from('legal_chunks')
      .select('id')
      .is('embedding', null)
      .range(offset, offset + pageSize - 1);

    if (error) {
      throw new Error(`Lỗi đọc danh sách chunk thiếu embedding: ${error.message}`);
    }
    if (!data || data.length === 0) break;

    for (const row of data) {
      missingIds.add(row.id);
    }
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return missingIds;
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const limit = getNumericArg('--limit=', 0);
  const batchSize = Math.min(100, getNumericArg('--batch=', 50));
  const delayMs = getNumericArg('--delay=', 500);

  const chunks = await readAllProcessedChunks();
  console.log(`📦 Tổng số chunks local: ${chunks.length}`);

  const registry = new ModelRegistry({ apiKey: process.env.GEMINI_API_KEY });
  const embConfig = registry.getEmbeddingConfig();
  console.log(`🧠 Embedding Model: ${embConfig.modelName} (${embConfig.dimensions}d)`);

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.GEMINI_API_KEY) {
    console.error('❌ Thiếu SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY hoặc GEMINI_API_KEY trong .env.');
    process.exit(1);
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const missingIds = await fetchMissingEmbeddingIds(supabase);
  console.log(`🔍 Số chunks còn thiếu embedding trên Supabase: ${missingIds.size}`);

  let targetChunks = chunks.filter((c) => missingIds.has(c.id));
  if (limit > 0) {
    targetChunks = targetChunks.slice(0, limit);
  }

  if (targetChunks.length === 0) {
    console.log('✅ Toàn bộ kho luật trên Supabase đã có embedding đầy đủ!');
    return;
  }

  if (isDryRun) {
    console.log(`🔍 [DRY RUN] Sẽ backfill ${targetChunks.length} chunks theo lô ${batchSize} (delay ${delayMs}ms).`);
    return;
  }

  const embedder = new GeminiEmbeddingProvider({
    apiKey: process.env.GEMINI_API_KEY,
    modelName: embConfig.modelName,
    dimensions: embConfig.dimensions,
    batchSize,
    maxRetries: 5,
    retryBaseDelayMs: 2000,
  });

  const startedAt = Date.now();
  let updated = 0;

  for (let i = 0; i < targetChunks.length; i += batchSize) {
    const slice = targetChunks.slice(i, i + batchSize);
    const items = slice.map((c) => ({
      title: c.fullReference,
      text: `${c.fullReference}\n${c.content}`.slice(0, 6000),
    }));

    const vectors = await embedder.embedDocuments(items);
    const rows = slice.map((chunk, idx) => toSupabaseLegalRow(chunk, vectors[idx]));

    const { error } = await supabase
      .from('legal_chunks')
      .upsert(rows, { onConflict: 'id' });

    if (error) {
      throw new Error(`Lỗi upsert batch ở vị trí ${i}: ${error.message}`);
    }

    updated += slice.length;
    const pct = ((updated / targetChunks.length) * 100).toFixed(1);
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`⏳ Backfill tiến độ: ${updated}/${targetChunks.length} (${pct}%) • ${elapsedSec}s`);

    if (i + batchSize < targetChunks.length && delayMs > 0) {
      await sleep(delayMs);
    }
  }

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
