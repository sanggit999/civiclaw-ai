# Plan 028: Kiến Trúc & Thiết Kế CivicLaw Retrieval MCP Server

## 1. Kiến trúc Tổng thể
```
[Telegram User]
      │
      ▼
[Hermes Agent (WSL2 Ubuntu)] ──(Model: tencent/hy4-flash:free / Local vLLM)
      │
      │ JSON-RPC 2.0 (Streamable HTTP / Stdio Bridge) + x-api-key
      ▼
[CivicLaw Gateway (:3001) -> POST /mcp -> McpController -> CivicLawMcpHandler]
      ├── search_legal_db          ──▶ isOutOfScopeDomain() + HybridLegalRetriever / LegalSearchEngine
      ├── get_domain_overview      ──▶ getDomainLandscape() / getAllDomainLandscapes()
      ├── get_contract_audit_rules ──▶ IContractPolicyProvider.getPolicy()
      ├── verify_legal_citations   ──▶ RegexCitationVerifier.verify()
      └── report_legal_gap         ──▶ IGapRepository.recordQuery() (unresolved_queries ONLY)
```

## 2. Nguyên tắc Ponytail & Anti-Hardcode
- **Zero new external MCP SDK dependency (Ponytail Rung 3: Stdlib):** Giao thức MCP JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`) chỉ gồm vài phương thức chuẩn trên HTTP/JSON; tự cài đặt gọn trong `src/mcp/` bằng TypeScript thuần không cần cài thêm `@modelcontextprotocol/sdk`.
- **Tái sử dụng 100% helper sẵn có (Ponytail Rung 2):** Không nhân bản logic tìm kiếm, kiểm chứng trích dẫn hay ghi gap.
- **Anti-Poisoning Guardrail (Red Line):** Không cung cấp bất kỳ MCP tool nào có quyền `INSERT`/`UPDATE`/`DELETE` lên `legal_chunks` hoặc `system_configs`. Mọi đề xuất cập nhật chỉ đi qua `report_legal_gap` vào `unresolved_queries`.

## 3. Program Design (Interfaces & Files)
- `src/mcp/types.ts`:
  - `JsonRpcRequest`, `JsonRpcResponse`, `McpToolDefinition`, `McpToolCallResult`, `CivicLawMcpDependencies`.
  - Constants: `MCP_PROTOCOL_VERSION = '2024-11-05'`, `DEFAULT_MCP_SEARCH_LIMIT = 5`, `MAX_MCP_SEARCH_LIMIT = 10`.
- `src/mcp/civiclaw-mcp-handler.ts`:
  - `class CivicLawMcpHandler`:
    - `getToolDefinitions(): McpToolDefinition[]`
    - `handleJsonRpc(request: JsonRpcRequest): Promise<JsonRpcResponse | null>`
    - `callTool(name: string, args: Record<string, unknown>): Promise<McpToolCallResult>`
- `src/api/controllers/mcp-controller.ts`:
  - `class McpController`: parse JSON-RPC body, gọi `CivicLawMcpHandler.handleJsonRpc()`, trả `200 JSON` (hoặc `202` cho notifications không có `id`).
- `scripts/start-gateway.mjs`:
  - Khởi tạo `CivicLawMcpHandler` với các dependency đang dùng của Gateway (`hybridRetriever` / `searchEngine`, `policyProvider`, `gapRepo`) và đăng ký `router.register('POST', '/mcp', ...)`.
- `scripts/hermes-mcp-bridge.py` (tối giản cho WSL2 Ubuntu, dùng Python stdlib `urllib` + `ip route`):
  - Chạy qua `stdio` trong `~/.hermes/config.yaml`, tự dò Host IP WSL2 (`ip route`) để gọi `http://<HOST_IP>:3001/mcp` kèm `GATEWAY_API_KEY`, giúp cấu hình không bao giờ bị gãy khi Windows đổi IP WSL2 sau reboot!

> Đính chính (spec 033): tên bảng và `status` từng ghi là `knowledge_gaps` / `PENDING`, không tồn tại trong schema.
