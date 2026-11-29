# Bước 2 & 3: Kế hoạch Kỹ thuật — Spec 018

## A. Kiến trúc & Ranh giới An toàn
1. **Contract Policy & Statutory Limits (`src/contract/`):**
   - `policy-types.ts`: Thêm `'rental_notice_min_days'` vào `StatutoryLimitRule['metric']`.
   - `statutory-limit-checker.ts`: Thêm `checkRentalNoticeDays(text, rule)` hỗ trợ tiếng Việt có dấu & không dấu, mặc định ngưỡng `30 ngày` (`Khoản 4 Điều 172 Luật Nhà ở 2023`), bỏ qua các cụm `"hoàn cọc ... ngày"` hoặc `"tháng"` >= 30 ngày.
   - `clause-verifier.ts`: Xử lý `limitRule.metric === 'rental_notice_min_days'`.
   - `policy-provider.ts`:
     - Bổ sung `unpaid_earned_wages`, `unlawful_social_insurance_waiver` vào `DEFAULT_LABOR_POLICY.prohibitions`.
     - Bổ sung `rental_notice_min_days` vào `DEFAULT_RENTAL_POLICY.limits`.
     - Bổ sung `unilateral_collateral_seizure` vào `DEFAULT_LOAN_POLICY.prohibitions`.
     - Tạo helper `mergeContractPolicies(baseDefault, dbPolicy)` trong `SupabaseContractPolicyProvider` để giữ tùy chỉnh từ DB đồng thời bổ sung các rule chuẩn mới còn thiếu.
2. **Knowledge Gap Hygiene (`src/rag/`, `src/agent/`):**
   - `src/rag/types.ts`: Thêm `skipGapRecording?: boolean` vào `RagQueryRequest`.
   - `src/rag/pipeline.ts`: Chỉ gọi `this.gapRecorder.recordQuery(...)` khi `!request.skipGapRecording`.
   - `src/agent/civic-law-agent.ts`: Ở `process()`, tính `canRetryAfterThisIteration = !hasRetriedQueryRewrite && this.config.enableQueryRewriteRetry && Boolean(this.llmProvider) && currentIteration < maxIterations`; truyền `skipGapRecording: canRetryAfterThisIteration` vào `search_legal_code`.
3. **Knowledge Gaps Admin (`admin/app/api/gaps/route.ts`, `admin/lib/api-client.ts`, `admin/app/gaps/page.tsx`):**
   - `PATCH /api/gaps`: Kiểm tra allowlist `['unreviewed', 'resolved', 'ignored']` (`400` nếu sai), hỗ trợ cả ID số lẫn UUID.
   - `updateUnresolvedQueryStatus`: Bắt `HttpError >= 400` trả `{ success: false, errorMessage }`.
   - `admin/app/gaps/page.tsx`: Bổ sung `TextInput` lọc nhanh theo từ khóa (có dấu & không dấu) và hiển thị `Banner` lỗi nếu cập nhật thất bại.
