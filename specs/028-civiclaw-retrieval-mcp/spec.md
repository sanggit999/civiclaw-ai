# Spec 028: CivicLaw Retrieval MCP Server (Hermes Agent Local & Telegram Integration)

## 1. Problem Statement (Vấn đề)
Hiện tại người dùng đã vận hành **Hermes Agent (`v0.23.3`)** kết nối **Telegram Bot** trong WSL2 Ubuntu với model miễn phí riêng (`tencent/hy4-flash:free`), trong khi **CivicLaw Central API Gateway (`:3001`)** có sẵn kho tri thức `8.666` chunks (7 bộ luật / 6 lĩnh vực), bộ kiểm chứng trích dẫn `RegexCitationVerifier`, quy tắc kiểm toán hợp đồng động (`system_configs`) và hàng đợi tri thức `unresolved_queries`.

Nếu để Hermes gọi qua `/api/v1/chat`, mỗi câu hỏi sẽ phải qua **2 tầng LLM** (Hermes LLM $\rightarrow$ Gemini LLM $\rightarrow$ Hermes LLM), gây chậm và tiêu tốn quota Gemini Free Tier. Ngược lại, nếu Hermes tự trả lời không qua kho CivicLaw hoặc tự ghi thẳng dữ liệu web vào `legal_chunks` sẽ dẫn đến **ảo giác điều luật** hoặc **đầu độc dữ liệu (Data Poisoning)**.

## 2. Desired Behavior (Hành vi mong muốn)
1. **Retrieval-only MCP Server (`0` Gemini LLM calls):**
   - Cung cấp endpoint MCP chuẩn **JSON-RPC 2.0 Streamable HTTP (`POST /mcp`)** trên Central API Gateway (`:3001`) được bảo vệ bởi `x-api-key` (`GatewaySecurityGuard`), tái sử dụng toàn bộ các helper sẵn có trong `src/` mà **không gọi Gemini LLM sinh chữ** (`generateContent`):
     1. `search_legal_db`: Kiểm tra `isOutOfScopeDomain`, thực thi `HybridLegalRetriever` (hoặc `LegalSearchEngine`), trả về cấu trúc chunks chuẩn (`fullReference`, `docNumber`, `article`, `content`, `score`, `isFound`, `outOfScope`).
     2. `get_domain_overview`: Tái sử dụng `getDomainLandscape` / `getAllDomainLandscapes` trả về bản đồ 6 lĩnh vực / 7 văn bản luật.
     3. `get_contract_audit_rules`: Tái sử dụng `IContractPolicyProvider` (nạp từ `system_configs`) để trả bộ quy tắc, ngưỡng phạt & điều khoản chuẩn cho Hermes tự đối chiếu hợp đồng.
     4. `verify_legal_citations`: Tái sử dụng `RegexCitationVerifier` để Hermes tự kiểm chứng chéo câu trả lời nháp với danh sách `chunkIds` / `fullReference` vừa tra cứu (chặn trích dẫn bịa, `0` LLM).
     5. `report_legal_gap`: Cho phép Hermes đẩy câu hỏi chưa có căn cứ, góp ý của người dùng, hoặc nguồn tham khảo tìm được trên web vào hàng đợi **`unresolved_queries` (`unreviewed`)** để Admin duyệt trên `/gaps` (**tuyệt đối không ghi đè trực tiếp vào `legal_chunks`**).
2. **WSL2 $\leftrightarrow$ Windows Gateway Bridge & Hermes Skill:**
   - Hỗ trợ một launcher/proxy mỏng phía WSL2 (hoặc HTTP header auth + auto-detect Host IP từ `ip route`) và file cấu hình `mcp_servers.civiclaw` trong `~/.hermes/config.yaml` kèm 1 Skill (`civiclaw-legal-assistant`) hướng dẫn Hermes quy trình chuẩn: `search_legal_db` $\rightarrow$ tổng hợp tự nhiên $\rightarrow$ `verify_legal_citations` $\rightarrow$ (nếu thiếu/sai) `report_legal_gap`.
3. **Song song hai chế độ:**
   - Web Admin (`:3000`) và `/api/v1/chat`, `/contracts/audit` vẫn tiếp tục dùng Google Gemini bình thường khi không dùng Hermes.

## 3. Tiêu chí Nghiệm thu BDD (`Given-When-Then`)
- **BDD 1 (MCP Handshake & Security):**
  - *Given* Gateway bật `GATEWAY_API_KEY`, *When* client gửi `POST /mcp` (`initialize` hoặc `tools/list`) không có `x-api-key`, *Then* Gateway trả `401 UNAUTHORIZED`; khi có `x-api-key` hợp lệ, trả về JSON-RPC 2.0 với đủ **5 tools**.
- **BDD 2 (Retrieval & Out-of-Scope `0` LLM):**
  - *Given* kho `8.666` chunks, *When* Hermes gọi `tools/call` `search_legal_db` với câu hỏi Luật Đất đai 2024, *Then* trả về các đoạn luật `31/2024/QH15` kèm `isFound: true` mà **không gọi `GeminiLlmProvider`**. Khi hỏi về Hình sự/Thuế, trả `outOfScope: true` và gợi ý `report_legal_gap`.
- **BDD 3 (Citation Verification `0` LLM):**
  - *Given* câu trả lời nháp do model Hermes viết có chứa `[Điều 999 Nghị định 999/2099/NĐ-CP]` không nằm trong `contextChunks`, *When* gọi `verify_legal_citations`, *Then* trả về `isValid: false` và liệt kê trích dẫn chưa kiểm chứng trong `unverifiedCitations`.
- **BDD 4 (HITL Anti-Poisoning Gap Proposal):**
  - *Given* người dùng phản hồi điều khoản mới hoặc DB thiếu, *When* Hermes gọi `report_legal_gap`, *Then* bản ghi được lưu vào `unresolved_queries` (`status: unreviewed`, kèm `suggestedSourceUrl` / `userFeedback` nếu có), **không** chỉnh sửa bảng `legal_chunks`.
- **BDD 5 (Live Hermes WSL2 Integration):**
  - *Given* Hermes Gateway đang chạy trong WSL2 Ubuntu, *When* khai báo `mcp_servers.civiclaw` và Skill trong `~/.hermes/`, *Then* Hermes nhận đủ 5 tools của CivicLaw và trả lời được câu hỏi luật qua Telegram.

> Đính chính (spec 033): tên bảng và `status` từng ghi là `knowledge_gaps` / `PENDING`, không tồn tại trong schema.
