# Bước 4: Chia Lát Dọc (Vertical Slicing Tasks) — Spec 018

- [x] **Lát 1 (Contract Rules Mới & Policy Merge):**
  - Viết TDD tests cho `unpaid_earned_wages`, `unlawful_social_insurance_waiver`, `rental_notice_min_days`, `unilateral_collateral_seizure` (có dấu & không dấu, kèm negative guards) và `SupabaseContractPolicyProvider` merge defaults.
  - Cập nhật `src/contract/{policy-types,statutory-limit-checker,clause-verifier,policy-provider}.ts`.
  - *Kiểm tra:* `npx vitest run specs/018-legal-business-rules-and-gap-hygiene/tests/business-rules.test.ts specs/006-contract-auditor-agent/tests/*.test.ts`

- [x] **Lát 2 (Knowledge Gap Hygiene trong ReAct Loop):**
  - Viết TDD tests xác nhận Vòng 1 miss + Vòng 2 trúng thì `gapRecorder` gọi `0` lần; cả 2 vòng đều miss thì ghi đúng `1` lần.
  - Cập nhật `src/rag/types.ts`, `src/rag/pipeline.ts`, `src/agent/civic-law-agent.ts`.
  - *Kiểm tra:* `npx vitest run specs/018-legal-business-rules-and-gap-hygiene/tests/business-rules.test.ts specs/015-conversational-agentic-rag/tests/conversational-rag.test.ts`

- [x] **Lát 3 (`/gaps` Search Có dấu/Không dấu & API Validation + Toàn trình Verification):**
  - Viết TDD test cho `PATCH /api/gaps` (reject status sai -> 400, hỗ trợ UUID/số) và cập nhật `admin/app/api/gaps/route.ts`, `admin/lib/api-client.ts`, `admin/app/gaps/page.tsx`.
  - Chạy `npm run build`, `npx --prefix admin tsc --noEmit`, full `npm test`, Code Review Gate độc lập, kiểm tra live Gateway/Chrome và đẩy lên `origin/main`.
