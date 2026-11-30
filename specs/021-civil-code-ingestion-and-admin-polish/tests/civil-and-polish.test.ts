import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { GET as getFavicon } from '../../../admin/app/favicon.ico/route.js';
import { cleanLegalText } from '../../../src/ingestion/cleaner.js';
import { parseLegalText } from '../../../src/ingestion/parser.js';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DOCUMENT_TITLE_CATALOG } from '../../../src/storage/types.js';
import { normalizeDomain } from '../../../scripts/upload-chunks-to-supabase.mjs';

describe('Spec 021 - BLDS 2015 Ingestion & Admin UI Polish', () => {
  it('Lát 1a (BDD 1): cleanLegalText & parseLegalText khử sạch Mục lục/[sửa] và sinh ID duy nhất', () => {
    const dirtyWikisourceSample = `Bộ luật Dân sự nước Cộng hòa xã hội chủ nghĩa Việt Nam 2015
Mục lục
1 Phần thứ ba. NGHĨA VỤ VÀ HỢP ĐỒNG
1.1 Chương XV. QUY ĐỊNH CHUNG
1.1.1.1 Điều 274. Nghĩa vụ

Điều 273. Xử lý tài sản[sửa]
1. Bên có quyền xử lý tài sản bảo đảm theo thỏa thuận.

Điều 274. Nghĩa vụ[sửa]
Nghĩa vụ là việc mà theo đó một hoặc nhiều chủ thể phải chuyển giao vật.
`;
    const cleaned = cleanLegalText(dirtyWikisourceSample);
    expect(cleaned).not.toContain('[sửa]');
    expect(cleaned).not.toContain('Mục lục');
    expect(cleaned).not.toContain('1.1 Chương XV');

    const chunks = parseLegalText(cleaned, {
      docNumber: '91/2015/QH13',
      title: 'Bộ luật Dân sự 2015',
      domain: 'CIVIL',
      issueDate: '2015-11-24',
      effectiveDate: '2017-01-01',
      isActive: true,
    });

    const ids = new Set(chunks.map((c) => c.id));
    expect(chunks.length).toBe(2);
    expect(ids.size).toBe(chunks.length);
  });

  it('Lát 1b (BDD 1): Dữ liệu thật 91_2015_QH13.chunks.json sạch trùng lặp ID và tìm trúng Điều 123, 299, 468', () => {
    expect(normalizeDomain('CIVIL')).toBe('CIVIL');
    expect(DOCUMENT_TITLE_CATALOG['91/2015/QH13']).toBe('Bộ luật Dân sự 2015');

    const civilPath = path.resolve('data/processed/91_2015_QH13.chunks.json');
    expect(fs.existsSync(civilPath)).toBe(true);
    const civilChunks: LegalChunk[] = JSON.parse(fs.readFileSync(civilPath, 'utf-8'));

    expect(civilChunks.length).toBeGreaterThan(1500);
    const uniqueIds = new Set(civilChunks.map((c) => c.id));
    expect(uniqueIds.size).toBe(civilChunks.length);
    expect(civilChunks.some((c) => c.content.includes('[sửa]'))).toBe(false);

    const engine = new LegalSearchEngine(civilChunks);
    const r117 = engine.search('dieu kien co hieu luc cua giao dich dan su', {
      domain: 'CIVIL',
      skipGapLogging: true,
    });
    expect(r117.isFound).toBe(true);
    expect(r117.results.some((r) => r.chunk.article === 'Điều 117')).toBe(true);

    const r123 = engine.search('giao dich dan su vo hieu do vi pham dieu cam', {
      domain: 'CIVIL',
      skipGapLogging: true,
    });
    expect(r123.isFound).toBe(true);
    expect(r123.results.some((r) => r.chunk.article === 'Điều 123')).toBe(true);

    const r299 = engine.search('xu ly tai san bao dam', {
      domain: 'CIVIL',
      skipGapLogging: true,
    });
    expect(r299.isFound).toBe(true);
    expect(r299.results.some((r) => r.chunk.article === 'Điều 299')).toBe(true);

    const r468 = engine.search('lai suat vay', {
      domain: 'CIVIL',
      skipGapLogging: true,
    });
    expect(r468.isFound).toBe(true);
    expect(r468.results.some((r) => r.chunk.article === 'Điều 468')).toBe(true);
  });

  it('Lát 2 (BDD 2): Route /favicon.ico trả về HTTP 200 image/svg+xml khớp đúng admin/app/icon.svg', async () => {
    const res = await getFavicon();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    const body = await res.text();
    const expectedIcon = fs.readFileSync(path.resolve('admin/app/icon.svg'), 'utf-8');
    expect(body.trim()).toBe(expectedIcon.trim());
  });
});
