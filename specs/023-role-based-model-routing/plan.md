# Plan 023: Kiến Trúc & Thiết Kế `ModelRegistry` (Ponytail)

## 1. Kiến trúc Thành phần
- **Module mới:** `src/rag/model-registry.ts`
  - `LlmRole = 'ROUTER_REWRITE' | 'RAG_SYNTHESIS' | 'CONTRACT_AUDITOR'`
  - `DEFAULT_ROLE_MODEL_CONFIG`: Bảng hằng số mặc định & tên biến môi trường tương ứng cho từng role + embedding (`gemini-embedding-001`, 768d).
  - `ModelRegistry` class: Khởi tạo và lưu 3 instance `GeminiLlmProvider` riêng biệt (mỗi instance sở hữu bộ đếm Circuit Breaker & cooldown riêng), cung cấp `getProvider(role)`, `getRoleConfig(role)`, `getEmbeddingConfig()`, `getAllCircuitStates()`.
- **Tích hợp vào Gateway & Eval:**
  - `scripts/start-gateway.mjs`: Dùng `new ModelRegistry()` để cấp:
    - `routerProvider` (`ROUTER_REWRITE`) -> `SinglePassLlmInputRouter`, `RuleAndLlmQueryCondenser`, `CivicLawAgent` (`llmProvider` dùng cho Query Rewrite)
    - `synthesisProvider` (`RAG_SYNTHESIS`) -> `GroundedRagPipeline`
    - `auditorProvider` (`CONTRACT_AUDITOR`) -> `ContractAuditorAgent`
  - `scripts/run-eval.mjs`: Dùng `synthesisProvider` cho Live RAG.
- **Telemetry & Admin UI:**
  - `src/api/controllers/health-controller.ts`: Bổ sung `getRoleCircuitStates?: () => Record<LlmRole, LlmCircuitStatus>` và `embeddingModel?: { modelName: string; dimensions: number }` vào `HealthControllerOptions`; giữ nguyên toàn bộ khóa JSON cũ để tương thích ngược Spec 008/009/019.
  - `admin/lib/api-client.ts` & `admin/app/page.tsx`: Hiển thị tóm tắt 4 model chuyên biệt & trạng thái circuit trên thẻ `Mô hình LLM Phục Vụ`.
  - `.env.example`: Bổ sung tài liệu các biến `GEMINI_*_MODEL`.

## 2. Ranh giới & Invariants
- Tương thích ngược 100%: Khi `GEMINI_MODEL` cũ được cấu hình mà `GEMINI_SYNTHESIS_MODEL` chưa đặt, `RAG_SYNTHESIS` kế thừa `GEMINI_MODEL`.
- Không làm gãy test của `GeminiLlmProvider` hay `HealthController` cũ.
