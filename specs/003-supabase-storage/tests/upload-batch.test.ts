import { describe, it, expect } from 'vitest';
import { readAllProcessedChunks, toSupabaseRow } from '../../../scripts/upload-chunks-to-supabase.mjs';

describe('Batch Upload Pipeline (Slice 3)', () => {
  it('đọc chính xác toàn bộ chunks từ data/processed/ (tối thiểu 4.715 chunks)', async () => {
    const chunks = await readAllProcessedChunks();
    expect(chunks.length).toBeGreaterThanOrEqual(4715);
  });

  it('toàn bộ chunks thỏa mãn các ràng buộc schema của public.legal_chunks', async () => {
    const chunks = await readAllProcessedChunks();
    const validDomains = new Set(['TRAFFIC', 'LABOR', 'SOCIAL_INSURANCE', 'HOUSING', 'CIVIL', 'LAND', 'OTHER']);

    for (let i = 0; i < chunks.length; i++) {
      const row = toSupabaseRow(chunks[i]);

      // Ràng buộc 1: id không được rỗng
      expect(row.id).toBeDefined();
      expect(typeof row.id).toBe('string');
      expect(row.id.length).toBeGreaterThan(0);

      // Ràng buộc 2: doc_number không được rỗng
      expect(row.doc_number).toBeDefined();
      expect(typeof row.doc_number).toBe('string');
      expect(row.doc_number.length).toBeGreaterThan(0);

      // Ràng buộc 3: domain nằm trong whitelist ENUM CHECK
      expect(validDomains.has(row.domain)).toBe(true);

      // Ràng buộc 4: article và content không được rỗng
      expect(row.article).toBeDefined();
      expect(row.content).toBeDefined();
      expect(row.content.length).toBeGreaterThan(0);

      // Ràng buộc 5: full_reference phục vụ trích dẫn
      expect(row.full_reference).toBeDefined();
      expect(row.full_reference.length).toBeGreaterThan(0);
    }
  });

  it('phân chia toàn bộ chunks thành các lô chuẩn theo BATCH_SIZE 500', async () => {
    const chunks = await readAllProcessedChunks();
    const batchSize = 500;
    const totalBatches = Math.ceil(chunks.length / batchSize);

    expect(totalBatches).toBeGreaterThanOrEqual(10);

    const batches: unknown[][] = [];
    for (let i = 0; i < chunks.length; i += batchSize) {
      batches.push(chunks.slice(i, i + batchSize));
    }

    expect(batches.length).toBe(totalBatches);
    expect(batches[0].length).toBe(500);
    expect(batches[totalBatches - 1].length).toBe(chunks.length % batchSize || batchSize);
  });
});
