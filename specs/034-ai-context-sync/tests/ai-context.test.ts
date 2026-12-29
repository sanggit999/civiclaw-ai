import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const MAX_AUTOLOAD_CHARS = 8000;
const CODEX_DOC_MAX_BYTES = 32 * 1024;

// Bỏ frontmatter, banner và khác biệt xuống dòng trước khi so sánh
const read = (file: string): string => fs.readFileSync(file, 'utf-8').replace(/\r\n/g, '\n');
const body = (file: string): string => read(file).replace(/^---\n[\s\S]*?\n---\n/, '').trim();

const rules = fs.readdirSync('.claude/rules').filter((f) => f.endsWith('.md'));

describe('Spec 034: ngữ cảnh AI đủ và gọn', () => {
  it('AGENTS.md (Codex, Antigravity) chứa đủ CLAUDE.md và mọi rule', () => {
    const agents = read('AGENTS.md');
    for (const file of ['CLAUDE.md', ...rules.map((r) => path.join('.claude/rules', r))]) {
      expect(agents.includes(body(file)), `thiếu ${file}, hãy chạy npm run sync`).toBe(true);
    }
  });

  it('.agents/rules khớp bản gốc', () => {
    for (const r of rules) {
      expect(read(path.join('.agents/rules', r)).includes(body(path.join('.claude/rules', r))), r).toBe(true);
    }
  });

  it('phần tự nạp không phình quá ngân sách', () => {
    const total = ['CLAUDE.md', ...rules.map((r) => path.join('.claude/rules', r))]
      .reduce((sum, f) => sum + read(f).length, 0);
    expect(total).toBeLessThanOrEqual(MAX_AUTOLOAD_CHARS);
    expect(Buffer.byteLength(read('AGENTS.md'))).toBeLessThan(CODEX_DOC_MAX_BYTES);
  });

  it('mọi subagent có name và description để Claude Code nhận', () => {
    for (const f of fs.readdirSync('.claude/agents')) {
      expect(read(path.join('.claude/agents', f)), f).toMatch(/^---\nname: .+\ndescription: .+\n/);
    }
  });
});

describe('Spec 034: Gemini CLI', () => {
  it('GEMINI.md nạp AGENTS.md bằng cú pháp import, không chỉ link', () => {
    expect(read('GEMINI.md')).toMatch(/^@AGENTS\.md$/m);
  });
});
