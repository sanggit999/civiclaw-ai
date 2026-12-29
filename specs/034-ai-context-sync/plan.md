# Plan 034

```mermaid
graph LR
  M[CLAUDE.md + .claude/rules] -->|npm run sync| A[AGENTS.md: Codex]
  M -->|npm run sync| R[.agents/rules: Antigravity]
  A -->|@AGENTS.md| G[GEMINI.md: Gemini CLI]
  M --> C[Claude Code]
```
