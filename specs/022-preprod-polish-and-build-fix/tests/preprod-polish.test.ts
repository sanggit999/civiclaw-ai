import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SEARCH_MESSAGES } from '../../../src/search/engine.js';
import { DEFAULT_CIVIC_LAW_AGENT_OPTIONS } from '../../../src/agent/types.js';
import { formatHonestFallback } from '../../../src/agent/domain-landscape.js';
import { formatPersonalizedIdentity } from '../../../src/session/intent-router.js';

describe('Spec 022: Pre-Production Polish & Admin Build Fix', () => {
  it('t1: banner lỗi dùng đúng props Banner (status + description) và không dùng variant/message', () => {
    const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
    // Spec 048 gom banner lỗi vào component chung và bỏ banner "dữ liệu mẫu"
    const banner = read('admin/components/LoadErrorBanner.tsx');

    expect(read('admin/app/laws/page.tsx')).toContain('<LoadErrorBanner');
    expect(banner).toContain('status="error"');
    expect(banner).toContain('description={message}');

    expect(banner).not.toMatch(/<Banner[^>]*variant=/s);
    expect(banner).not.toMatch(/<Banner[^>]*\bmessage=/s);
  });

  it('t2: Đồng bộ thông điệp sang 7 văn bản luật / 6 lĩnh vực và bỏ hardcode 4.715 chunks', () => {
    expect(SEARCH_MESSAGES.NOT_FOUND_FALLBACK).toContain('7 văn bản luật hiện hành');
    expect(DEFAULT_CIVIC_LAW_AGENT_OPTIONS.queryRewritePromptTemplate).toContain('7 văn bản luật');
    expect(DEFAULT_CIVIC_LAW_AGENT_OPTIONS.queryRewritePromptTemplate).toContain('Đất đai 2024');

    const identity = formatPersonalizedIdentity({
      userPronoun: 'em',
      assistantPronoun: 'anh',
      formality: 'friendly',
    });
    expect(identity).toContain('7 văn bản luật thuộc 6 lĩnh vực cốt lõi');

    const startGatewayPath = path.resolve(process.cwd(), 'scripts/start-gateway.mjs');
    const gatewaySource = fs.readFileSync(startGatewayPath, 'utf8');
    expect(gatewaySource).not.toContain('4.715 chunks');
  });

  it('t2-compat: Bảo toàn hợp đồng fallback của Spec 012 (domain-landscape)', () => {
    const fallback = formatHonestFallback('luật hình sự');
    expect(fallback).toContain('nằm ngoài phạm vi 6 lĩnh vực trên');
  });
});
