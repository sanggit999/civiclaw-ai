# Plan 050

## Hợp đồng

- Component mới `admin/components/SessionTotals.tsx`: `SessionTotals({ stats, failed, onRetry }: SessionTotalsProps)`.
  - `stats: AdminSystemStats | null`, `failed: boolean`, `onRetry: () => void`.
  - `stats === null` → hai thẻ hiện "—". `failed` → thêm `LoadErrorBanner`.
- `admin/app/sessions/page.tsx`: đọc `fetchAdminStats()` song song với danh sách, trong cùng hàm của nút "Làm mới". Hai lỗi độc lập nhau. Badge danh sách: `N phiên gần nhất`.
- Không đổi API, data model, cấu hình (không có `ConfigOptions` mới).

## Luồng

```mermaid
flowchart LR
  R[Làm mới / mở trang] --> S[fetchChatSessions] --> L[Danh sách 30 gần nhất]
  R --> T[fetchAdminStats] --> C[SessionTotals]
  T -- lỗi --> F["—" + Thử lại]
```

Component tách riêng vì repo không có DOM test: render tĩnh một component nhận props là cách kiểm được hành vi "số thật / lỗi". Phần nối trong trang kiểm bằng Playwright.
