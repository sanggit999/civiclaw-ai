import { SupabaseClient } from '@supabase/supabase-js';
import { LegalChunk } from '../ingestion/types.js';
import { IEmbeddingProvider } from '../rag/gemini-embedding-provider.js';
import { toSupabaseLegalRow } from './types.js';

/** Giới hạn số ký tự mỗi đoạn đưa vào model embedding */
const MAX_EMBEDDING_CHARS = 6000;
const PAGE_SIZE = 1000;

export interface BackfillOptions {
  client: SupabaseClient;
  provider: IEmbeddingProvider;
  column: 'embedding' | 'embedding_local';
  chunks: LegalChunk[];
  batchSize: number;
  /** Nghỉ giữa hai lô, cho API có hạn mức */
  delayMs?: number;
  /** Chỉ làm tối đa chừng này đoạn */
  limit?: number;
  onProgress?: (done: number, total: number) => void;
}

/** Id các đoạn chưa có vector ở cột đang dùng */
async function fetchMissingIds(client: SupabaseClient, column: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client
      .from('legal_chunks')
      .select('id')
      .is(column, null)
      .order('id')
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`Lỗi đọc danh sách đoạn thiếu vector: ${error.message}`);
    for (const row of data ?? []) ids.add(row.id);
    if (!data || data.length < PAGE_SIZE) return ids;
  }
}

/**
 * Tạo vector cho các đoạn còn thiếu; chạy lại sau khi bị ngắt chỉ làm phần còn lại.
 * Chỉ ghi cột đang dùng, không gửi cột vector kia để upsert không xoá nó.
 */
export async function backfillEmbeddings(options: BackfillOptions): Promise<number> {
  const { client, provider, column, batchSize, delayMs = 0 } = options;
  const missing = await fetchMissingIds(client, column);
  const targets = options.chunks.filter((c) => missing.has(c.id)).slice(0, options.limit || undefined);

  for (let i = 0; i < targets.length; i += batchSize) {
    const slice = targets.slice(i, i + batchSize);
    const vectors = await provider.embedDocuments(
      slice.map((c) => ({
        title: c.fullReference,
        text: `${c.fullReference}\n${c.content}`.slice(0, MAX_EMBEDDING_CHARS),
      }))
    );
    const rows = slice.map((chunk, index) => {
      const { embedding: _unused, ...row } = toSupabaseLegalRow(chunk);
      return { ...row, [column]: vectors[index] };
    });

    const { error } = await client.from('legal_chunks').upsert(rows, { onConflict: 'id' });
    if (error) throw new Error(`Lỗi ghi lô ở vị trí ${i}: ${error.message}`);

    options.onProgress?.(i + slice.length, targets.length);
    if (delayMs > 0 && i + batchSize < targets.length) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return targets.length;
}
