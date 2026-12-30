# Plan 038

## Hợp đồng

- `ChatController`: một hàm `readChatInput(req, res)` dùng chung cho `/chat` và `/chat/stream`, trả `{ query, sessionId, domain }` hoặc `null` sau khi đã gửi 400. `ChatRequestBody` bỏ `confidenceThreshold`.
- `CivicLawAgent.setConfidenceThreshold(value: number): void`.
- `GatewayDependencies.thresholdTarget?: Pick<CivicLawAgent, 'setConfidenceThreshold'>`: `createApiGateway` gọi khi `reload-config` nạp được `confidence_threshold`, rồi mới gọi `onConfigReloaded` sẵn có.

Không thêm cấu hình mới; giá trị đã được `config-loader` kiểm tra (0 < x <= 1).

## Luồng

```mermaid
flowchart LR
  R[POST reload-config] --> L[loadSearchSettings] --> E[searchEngine.updateConfig]
  L --> F[createApiGateway] --> A[agent.setConfidenceThreshold]
  C[POST chat] --> V[readChatInput] -->|sai kiểu| B[400]
  V --> P[pipeline] --> A
```
