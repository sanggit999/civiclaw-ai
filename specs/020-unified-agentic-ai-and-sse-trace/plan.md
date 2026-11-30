# Kế hoạch Kiến trúc & Thiết kế Chi tiết — Spec 020

## Bước 2: Kiến trúc & Hợp đồng Component (System Architecture)

### 1. Unified Tool `audit_contract_clause` (`src/agent/`)
- Thêm `'audit_contract_clause'` vào `AgentToolName` (`src/agent/types.ts`).
- Thêm `contractAuditor?: ContractAuditorAgent` vào `CivicLawAgentDependencies` (`src/agent/civic-law-agent.ts`). Nếu chưa truyền, tự khởi tạo `new ContractAuditorAgent(undefined, { searchEngine, llmProvider })` theo nguyên tắc lazy reuse.
- Hàm nhận diện `isContractClauseAuditRequest(rawQuery)`: chỉ kích hoạt khi hội đủ ý định thẩm định/rà soát điều khoản hợp đồng hoặc có dấu hiệu trích dẫn điều khoản cụ thể (`Điều N:`, `Khoản N:` kèm câu hỏi kiểm tra/hợp lệ/trái luật/bẫy), tránh false-positive với câu hỏi lý thuyết.
- Khi gọi `audit_contract_clause`, dùng `request.rawUserQuery || request.query` để giữ nguyên 100% con số và câu chữ gốc của điều khoản.

### 2. Bounded Query Decomposition (`src/agent/`)
- Thêm vào `CivicLawAgentOptions`:
  - `enableMultiQueryDecomposition?: boolean` (default `true`)
  - `maxSubQueries?: number` (default `2` — chặn bùng nổ token & quota)
- Helper `decomposeMultiIntentQuery(query: string, maxSubQueries: number): string[]`:
  - Nhận diện mẫu *"So sánh ... A với/và B ..."* (vd: giữ chung hành vi + tách 2 đối tượng `A`, `B`).
  - Nhận diện mẫu câu ghép 2 vế phân tách bằng `"; "` / `"? "` hoặc `", và "` / `", còn "` khi mỗi vế đủ nghĩa (`>= 3` từ).
  - Nếu tìm được `>= 2` vế hợp lệ (cắt tối đa `maxSubQueries`), chạy `Promise.all` gọi tool `search_legal_code`, khử trùng lặp `citations` & `verifiedSources` theo `fullReference`, tổng hợp phản hồi (dùng `llmProvider.generate` ràng buộc nguồn đã verify hoặc ghép đoạn có cấu trúc nếu offline/LLM lỗi).

### 3. Real SSE Progress Trace (`src/agent/`, `src/session/`, `src/api/controllers/`, `admin/lib/api-client.ts`)
- Thêm `onProgress?: (event: { phase: string; message: string }) => void` vào `CivicLawAgentRequest` & `ContextualRagRequest`.
- `ContextualRagPipeline.chat()` và `CivicLawAgent.process()` phát sự kiện tiến trình thực tế ngay tại từng bước xử lý.
- `ChatController.handleChatStream()` truyền callback xuống `ragPipeline.chat(..., onProgress)` -> `sse.sendProgress(phase, message)`, và đính kèm `thoughtTrace` vào payload `done`.
- `streamChatMessage()` trong `admin/lib/api-client.ts`: khi chạy trong browser (`typeof window !== 'undefined'`), gọi `fetch('/api/gateway/chat/stream')` qua `POST` và đọc từng SSE frame `event:` / `data:` qua `ReadableStream`; nếu môi trường Node test hoặc endpoint trả non-SSE thì giữ đường gọi `sendChatMessage` tương thích 100%.

---

## Bước 3: Call Graph & Sơ đồ Dòng Suy Luận

```mermaid
flowchart TD
    U[POST /api/v1/chat/stream] --> CC[ChatController.handleChatStream]
    CC -->|onProgress -> sse.sendProgress| CP[ContextualRagPipeline.chat]
    CP -->|ROUTING| IR[InputRouter / Condenser]
    CP --> CA[CivicLawAgent.process]
    CA -->|Contract Clause?| T_AUD[Tool: audit_contract_clause]
    CA -->|Multi-intent?| DEC[decomposeMultiIntentQuery <= 2]
    DEC -->|TOOL_CALL parallel| T_RAG[Tool: search_legal_code]
    CA -->|Single Query| T_RAG
    T_RAG -->|Miss Vòng 1 & RETRY_REWRITE| T_RAG
    T_AUD --> DONE[SSE done + thoughtTrace]
    T_RAG --> DONE
```

### Ràng buộc An toàn & Ponytail / Anti-Hardcode
- Giới hạn cứng qua cấu hình `maxSubQueries` (mặc định `2`) và chỉ tách tối đa 1 lớp (không đệ quy decompose trên sub-query) để bảo vệ Free Tier RPM và độ trễ.
- Tuyệt đối tái sử dụng `ContractAuditorAgent` và `GroundedRagPipeline`, không nhân bản logic chấm điểm hay trích dẫn.
