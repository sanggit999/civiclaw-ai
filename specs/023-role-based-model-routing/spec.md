# Spec 023: Tách Mô Hình LLM Theo Vai Trò Chuyên Biệt (Role-Based Model Routing)

## 1. Vấn đề (Problem Statement)
Hiện tại toàn bộ hệ thống CivicLaw AI (`SinglePassLlmInputRouter`, `RuleAndLlmQueryCondenser`, `CivicLawAgent` Query Rewrite, `GroundedRagPipeline` và `ContractAuditorAgent`) dùng chung một thực thể `GeminiLlmProvider` (`gemini-3.5-flash-lite`, fallback `gemini-3.8-flash`). Thiết kế dùng chung này gây 3 hạn chế lớn trước khi mở rộng sang Semantic Hybrid & Agentic chuyên sâu:
1. **Lệch tải tác vụ:** Tác vụ phân luồng/viết lại truy vấn ngắn dùng chung model và giới hạn với tác vụ tổng hợp câu trả lời trích dẫn luật hoặc thẩm định hợp đồng chuyên sâu.
2. **Dính chùm Circuit Breaker:** Khi một tác vụ (ví dụ Contract Audit) chạm giới hạn `429/503`, Circuit Breaker toàn cục chuyển sang `OPEN` khiến cả luồng Hỏi đáp RAG lẫn Input Router đều bị ngắt cùng lúc.
3. **Chưa tách cấu hình Embedding:** Chuẩn bị cho Tầng 3 Semantic (`pgvector`) cần khai báo tường minh model embedding (`gemini-embedding-001`, `768` chiều) tách khỏi nhóm chat/reasoning models.

## 2. Hành vi mong muốn & Tiêu chí Nghiệm thu (BDD)
- **Given** hệ thống khởi tạo `ModelRegistry` từ biến môi trường (hoặc cấu hình truyền vào),
  **When** không có override tùy chỉnh trong `.env`,
  **Then** hệ thống cấp phát 3 LLM provider độc lập và 1 cấu hình Embedding theo mặc định chuẩn:
  - `ROUTER_REWRITE`: `gemini-3.5-flash-lite` (fallback: `gemini-3.1-flash-lite`)
  - `RAG_SYNTHESIS`: `gemini-3.8-flash` (fallback: `gemini-3.5-flash`)
  - `CONTRACT_AUDITOR`: `gemini-2.5-pro` (fallback: `gemini-3.8-flash`)
  - `EMBEDDING`: `gemini-embedding-001` (`768` chiều)
- **Given** cấu hình `.env` có khai báo riêng (ví dụ `GEMINI_ROUTER_MODEL`, `GEMINI_SYNTHESIS_MODEL`, `GEMINI_AUDITOR_MODEL`, `GEMINI_EMBEDDING_MODEL`),
  **When** khởi tạo `ModelRegistry`,
  **Then** mỗi vai trò ưu tiên dùng đúng model đã cấu hình trong `.env` (không hardcode cố định).
- **Given** role `CONTRACT_AUDITOR` gặp lỗi `429/503` liên tiếp vượt ngưỡng khiến Circuit Breaker riêng chuyển `OPEN`,
  **When** kiểm tra trạng thái `RAG_SYNTHESIS` và `ROUTER_REWRITE`,
  **Then** Circuit Breaker của 2 role còn lại vẫn giữ trạng thái `CLOSED` và hoạt động bình thường.
- **Given** client gọi `GET /api/v1/health`,
  **When** Gateway phản hồi JSON,
  **Then** giữ nguyên tương thích các trường `llm.configured`, `llm.model`, `llm.fallbackModel`, `llm.circuitState` và bổ sung bản đồ `llm.roles` (trạng thái từng vai trò) cùng `llm.embedding` để Admin Dashboard giám sát trực quan.
