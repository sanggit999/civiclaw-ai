import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { LegalChunk } from '../../../src/ingestion/types.js';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DOCUMENT_TITLE_CATALOG, normalizeDomain } from '../../../src/storage/types.js';
import {
  getAllDomainLandscapes,
  getDomainLandscape,
  isOutOfScopeDomain,
} from '../../../src/agent/domain-landscape.js';
import { CivicLawAgent } from '../../../src/agent/civic-law-agent.js';
import { GroundedRagPipeline, createRetrieverFromSearchEngine } from '../../../src/rag/pipeline.js';
import { RegexCitationVerifier } from '../../../src/rag/citation-verifier.js';
import type { ILlmProvider } from '../../../src/rag/types.js';
import { normalizeDomain as scriptNormalizeDomain } from '../../../scripts/upload-chunks-to-supabase.mjs';

describe('Spec 027: Luật Đất Đai 2024 (31/2024/QH15) & Lĩnh vực thứ 6 (LAND)', () => {
  it('t1: Tệp 31_2024_QH15.chunks.json sạch trùng ID/rác và tra cứu trúng điều luật Đất đai 2024', () => {
    expect(normalizeDomain('đất đai')).toBe('LAND');
    expect(scriptNormalizeDomain('LAND')).toBe('LAND');
    expect(DOCUMENT_TITLE_CATALOG['31/2024/QH15']).toBe('Luật Đất đai 2024');

    const landPath = path.resolve('data/processed/31_2024_QH15.chunks.json');
    expect(fs.existsSync(landPath)).toBe(true);
    const landChunks: LegalChunk[] = JSON.parse(fs.readFileSync(landPath, 'utf-8'));

    expect(landChunks.length).toBeGreaterThan(1500);
    const uniqueIds = new Set(landChunks.map((c) => c.id));
    expect(uniqueIds.size).toBe(landChunks.length);
    expect(landChunks.some((c) => c.content.includes('[sửa]'))).toBe(false);
    expect(landChunks.every((c) => c.domain === 'LAND' && c.docNumber === '31/2024/QH15')).toBe(
      true
    );

    const engine = new LegalSearchEngine(landChunks);
    const res = engine.search('nguyên tắc bồi thường về đất khi Nhà nước thu hồi đất', {
      domain: 'LAND',
    });
    expect(res.isFound).toBe(true);
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0].chunk.docNumber).toBe('31/2024/QH15');
  });

  it('t3: Agent mở rộng đủ 6 lĩnh vực, nhận diện LAND & không chặn câu hỏi Đất đai sang Out of Scope', async () => {
    const landscapes = getAllDomainLandscapes();
    expect(Object.keys(landscapes)).toHaveLength(6);
    expect(getDomainLandscape('đất đai')?.domain).toBe('LAND');
    expect(isOutOfScopeDomain('thủ tục cấp sổ đỏ đất nông nghiệp').isOutOfScope).toBe(false);
    expect(isOutOfScopeDomain('thu hồi đất và giải phóng mặt bằng').isOutOfScope).toBe(false);

    const landPath = path.resolve('data/processed/31_2024_QH15.chunks.json');
    const landChunks: LegalChunk[] = JSON.parse(fs.readFileSync(landPath, 'utf-8'));
    const engine = new LegalSearchEngine(landChunks);

    const mockLlm: ILlmProvider = {
      async generate(prompt: string) {
        const ref =
          prompt.match(/\[NGUỒN THAM KHẢO 1\]:\s*([^\n]+)/i)?.[1]?.trim() ||
          'Điều 91 Luật Đất đai 2024';
        return {
          text: `Căn cứ [${ref}], việc bồi thường khi Nhà nước thu hồi đất phải bảo đảm dân chủ, khách quan, công bằng và đúng quy định.`,
          tokensUsed: 120,
        };
      },
    };
    const rag = new GroundedRagPipeline(
      createRetrieverFromSearchEngine(engine),
      { recordQuery: async () => null },
      mockLlm,
      new RegexCitationVerifier()
    );
    const agent = new CivicLawAgent(undefined, { ragPipeline: rag, searchEngine: engine });

    const overviewRes = await agent.process({ query: 'Quy định về Luật Đất đai 2024' });
    expect(overviewRes.decision?.action).toBe('domain_landscape');
    expect(overviewRes.domain).toBe('LAND');

    const queryRes = await agent.process({
      query: 'Nguyên tắc bồi thường về đất khi Nhà nước thu hồi đất',
      domain: 'LAND',
    });
    expect(queryRes.decision?.action).toBe('search_legal_code');
    expect(queryRes.isGrounded).toBe(true);
    expect(queryRes.citations.length).toBeGreaterThan(0);
  });
});
