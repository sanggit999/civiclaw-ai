# Bước 2 & Bước 3: Kế hoạch Kỹ thuật — Per-User Telegram Memory

---

# PHẦN A: BƯỚC 2 — KIẾN TRÚC (SYSTEM ARCHITECTURE)

## 1. Hợp đồng giữa các Component (Component Contracts)

Kế thừa trọn vẹn hạ tầng Spec 028 (`POST /mcp` JSON-RPC 2.0 trên Central API Gateway `:3001`, bảo vệ bởi `GatewaySecurityGuard` với `x-api-key`) và module phiên hiện có (`src/session/`):

```mermaid
flowchart LR
    TG["Telegram Users (1001, 2002...)"] -->|"Telegram Bot"| Hermes["Hermes Agent (WSL2 + CivicLaw Skill)"]
    Hermes -->|"POST /mcp (x-api-key)\nget_user_profile / update_user_profile / verify_legal_citations"| Guard["GatewaySecurityGuard"]
    Guard -->|"Valid API Key"| MCP["CivicLawMcpHandler (src/mcp/)"]
    MCP -->|"IUserProfileStore"| ProfileStore["SupabaseUserProfileStore (src/session/)"]
    MCP -->|"ISessionStore"| SessionStore["SupabaseSessionStore (src/session/)"]
    ProfileStore -->|"getSupabaseClient(true) [service_role]"| DB_Profiles[("public.user_profiles")]
    SessionStore -->|"getSupabaseClient(true) [service_role]"| DB_Sessions[("public.chat_sessions & chat_messages")]
```

* **Hermes Agent <-> `CivicLawMcpHandler` (`POST /mcp`):**
  - Giao thức: JSON-RPC 2.0 Streamable HTTP (`tools/list`, `tools/call`), `0` Gemini LLM calls.
  - Input bắt buộc cho tool hồ sơ: `telegramId` (string không rỗng, đã chuẩn hóa), `channel` tùy chọn (mặc định từ `UserProfileConfig.defaultChannel`).
  - Output Contract: `McpToolCallResult` (`content` JSON text + `structuredContent`), luôn gắn `isError: true` khi vi phạm validation hoặc lỗi DB.
* **`CivicLawMcpHandler` <-> `IUserProfileStore` & `ISessionStore`:**
  - Tái sử dụng `getSupabaseClient(true)` (`src/storage/supabase-client.ts`) ở backend (`service_role`) và tái sử dụng `SupabaseSessionStore` (`src/session/supabase-session-store.ts`).

---

## 2. Mô hình Dữ liệu (Data Models & Schemas — Chuẩn `supabase-postgres-best-practices`)

Tuân thủ các quy tắc Postgres của Supabase:
- Tên bảng/cột `snake_case`, khóa chính `UUID DEFAULT gen_random_uuid()`, mốc thời gian `TIMESTAMPTZ DEFAULT timezone('utc', now())`.
- **Chỉ mục tối ưu (`query-missing-indexes`):**
  - Ràng buộc `UNIQUE (channel, external_user_id)` trên `public.user_profiles` tự tạo B-tree unique index phục vụ lookup $O(\log N)$ theo người dùng.
  - Partial B-tree index trên `public.chat_sessions (external_user_id, updated_at DESC) WHERE external_user_id IS NOT NULL` và `(external_user_id, external_session_key) WHERE external_session_key IS NOT NULL` để không làm phình index với các phiên web cũ (`NULL`).
- **Bảo mật & RLS (`security-rls-basics`):**
  - `public.user_profiles` chứa bối cảnh cá nhân (PII tiềm ẩn) nên **BẮT BUỘC** bật `ENABLE ROW LEVEL SECURITY`, **KHÔNG** tạo policy `USING (true)` cho `anon` hay `authenticated`, và `REVOKE ALL ... FROM anon, authenticated`. Chỉ `service_role` (CivicLaw Backend sau `x-api-key`) được phép đọc/ghi.
- **Migration Idempotent (`specs/029-per-user-telegram-memory/schema.sql`):**

```sql
-- 1. Bảng lưu hồ sơ & bộ nhớ dài hạn theo từng người dùng kênh ngoài (Telegram)
CREATE TABLE IF NOT EXISTS public.user_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel TEXT NOT NULL DEFAULT 'telegram',
    external_user_id TEXT NOT NULL,
    display_name TEXT NULL,
    preferred_domain TEXT NULL,
    profile_facts JSONB NOT NULL DEFAULT '{}'::jsonb,
    memory_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_session_id UUID NULL REFERENCES public.chat_sessions(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- Ràng buộc toàn vẹn dữ liệu (Idempotent DO blocks)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_user_profiles_channel_external_id'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT uq_user_profiles_channel_external_id
            UNIQUE (channel, external_user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_user_profiles_channel'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT chk_user_profiles_channel
            CHECK (channel IN ('telegram', 'web', 'api'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_user_profiles_external_user_id_valid'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT chk_user_profiles_external_user_id_valid
            CHECK (length(trim(external_user_id)) > 0 AND length(external_user_id) <= 128);
    END IF;
END $$;

-- 2. Mở rộng chat_sessions để lưu ánh xạ người dùng & phiên ngoài bền vững
ALTER TABLE public.chat_sessions
    ADD COLUMN IF NOT EXISTS external_user_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS external_session_key TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_sessions_external_user
    ON public.chat_sessions (external_user_id, updated_at DESC)
    WHERE external_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_sessions_external_key
    ON public.chat_sessions (external_user_id, external_session_key)
    WHERE external_session_key IS NOT NULL;

-- 3. RLS nghiêm ngặt cho user_profiles (chỉ service_role truy cập qua Backend)
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on user_profiles" ON public.user_profiles;
CREATE POLICY "Service role full access on user_profiles"
    ON public.user_profiles
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

REVOKE ALL ON TABLE public.user_profiles FROM anon, authenticated;
GRANT ALL ON TABLE public.user_profiles TO service_role;
```

---

## 3. Ràng buộc & Ranh giới Bất biến (Invariants, Red Lines & Anti-Hardcode)
* **Cô lập Người dùng Tuyệt đối (Strict Tenant/User Isolation):**
  - Mọi truy vấn đọc/ghi `user_profiles` và khôi phục `chat_sessions` cho kênh Telegram **BẮT BUỘC** lọc theo đúng cặp `(channel, external_user_id)` đã validate tại trust boundary.
  - Tuyệt đối không dùng khóa mặc định dùng chung (như `'default'` hoặc `'hermes-mcp-default'`) cho `user_profiles`. Nếu thiếu `telegramId`, từ chối thực thi (`isError: true`).
* **Bảo vệ PII & Giới hạn Bộ nhớ (Bounded Memory & Zero Cross-PII Leakage):**
  - Không lưu trữ bí mật (mật khẩu, token, số thẻ ngân hàng) trong `profile_facts`; giới hạn số lượng key (`maxFactsPerUser`), độ dài mỗi giá trị (`maxFactValueLength`) và số ghi chú (`maxNotesPerUser`, `maxNoteLength`).
  - Hermes Skill (`civiclaw-legal-assistant`) cấm ghi dữ liệu khách hàng vào file toàn cục `~/.hermes/MEMORY.md` hoặc `USER.md`.
* **Ponytail 7-Rung Reuse:**
  - Tái sử dụng `CivicLawMcpHandler`, `toToolResult`, `SupabaseSessionStore`, `getSupabaseClient(true)` và `normalizeDomain` (`src/storage/types.ts`). Không dựng MCP server riêng, không tạo thêm thư mục `src/memory/` mới nếu `src/session/` đã đảm nhiệm lưu trữ phiên & hồ sơ.
* **Chính sách Không Hardcode (Anti-Hardcode Boundaries):**
  - Mọi giới hạn (`maxFactsPerUser`, `maxNotesPerUser`, `maxNoteLength`, `maxFactValueLength`, `maxExternalUserIdLength`, `defaultChannel`) phải đặt trong `UserProfileConfig` và `DEFAULT_USER_PROFILE_CONFIG`.
  - Dữ liệu giả lập (`telegramId: "1001"`, `"2002"`, ...) chỉ nằm trong `specs/029-per-user-telegram-memory/tests/` và `spec.md` mock-up, tuyệt đối không xuất hiện trong `src/`.

---

# PHẦN B: BƯỚC 3 — PROGRAM DESIGN (THIẾT KẾ CHI TIẾT MÃ NGUỒN)

## 1. Kiểu dữ liệu & Interfaces (Types)

```typescript
export type UserChannel = 'telegram' | 'web' | 'api';

export interface UserMemoryNote {
  text: string;
  createdAt: string; // ISO 8601 UTC
}

export interface UserProfile {
  id: string;
  channel: UserChannel;
  externalUserId: string;
  displayName?: string;
  preferredDomain?: string;
  profileFacts: Record<string, string>;
  memoryNotes: UserMemoryNote[];
  lastSessionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateUserProfileInput {
  channel?: UserChannel;
  externalUserId: string;
  displayName?: string;
  preferredDomain?: string;
  profileFacts?: Record<string, string>;
  note?: string;
  replaceFacts?: boolean;
  lastSessionId?: string;
}

export interface IUserProfileStore {
  getProfile(externalUserId: string, channel?: UserChannel): Promise<UserProfile | null>;
  upsertProfile(input: UpdateUserProfileInput): Promise<UserProfile>;
  deleteProfile(externalUserId: string, channel?: UserChannel): Promise<boolean>;
}

// Cấu hình linh hoạt - Tránh hardcode số ma thuật
export interface UserProfileConfig {
  readonly defaultChannel?: UserChannel;
  readonly maxExternalUserIdLength?: number;
  readonly maxFactsPerUser?: number;
  readonly maxFactKeyLength?: number;
  readonly maxFactValueLength?: number;
  readonly maxNotesPerUser?: number;
  readonly maxNoteLength?: number;
}

export const DEFAULT_USER_PROFILE_CONFIG: Required<UserProfileConfig> = {
  defaultChannel: 'telegram',
  maxExternalUserIdLength: 128,
  maxFactsPerUser: 20,
  maxFactKeyLength: 48,
  maxFactValueLength: 240,
  maxNotesPerUser: 15,
  maxNoteLength: 300,
};
```

Mở rộng `CivicLawMcpDependencies` (`src/mcp/types.ts`):
- Thêm `userProfileStore?: IUserProfileStore;`
- Thêm `userProfileConfig?: UserProfileConfig;`

Mở rộng `ISessionStore` (`src/session/types.ts` — tùy chọn backward-compatible):
- `findSessionByExternalKey?(externalUserId: string, externalSessionKey: string): Promise<ChatSession | null>;`
- `createSession(title?: string, userId?: string, externalMeta?: { externalUserId?: string; externalSessionKey?: string }): Promise<ChatSession>;`

## 2. Danh mục Hàm & Chữ ký (Signatures)

* `normalizeExternalUserId(raw: unknown, config?: UserProfileConfig): string`
  - **Tham số:** `raw` (giá trị `telegramId` / `userId` từ MCP args)
  - **Trả về:** Chuỗi `externalUserId` đã `trim()`, loại bỏ tiền tố dư nếu có, kiểm tra không rỗng, không chứa ký tự điều khiển (`[\u0000-\u001F\u007F]`), độ dài `<= maxExternalUserIdLength`.
  - **Ngoại lệ:** Ném `Error` có thông báo rõ ràng để `CivicLawMcpHandler` trả `toToolResult({ error }, true)`.
* `CivicLawMcpHandler.handleGetUserProfile(args: Record<string, unknown>): Promise<McpToolCallResult>`
  - Đọc `telegramId` (hoặc alias `userId`), `channel`, gọi `userProfileStore.getProfile(...)`. Nếu có `lastSessionId` và `sessionStore`, có thể trả kèm `recentSessionTitle` (không lộ dữ liệu user khác).
* `CivicLawMcpHandler.handleUpdateUserProfile(args: Record<string, unknown>): Promise<McpToolCallResult>`
  - Validate `telegramId`, `preferredDomain` (chuẩn hóa qua `normalizeDomain` nếu hợp lệ), `profileFacts` và `note` theo `UserProfileConfig`, gọi `userProfileStore.upsertProfile(...)`.
* `CivicLawMcpHandler.persistVerifiedTurn(...)` (cập nhật từ Spec 028):
  - Nhận thêm `externalUserId?: string`. Khi `externalSessionMap` miss (sau restart), tra cứu `sessionStore.findSessionByExternalKey?.(externalUserId, externalSessionKey)` trước khi `createSession(...)`.

## 3. Sơ đồ Luồng Gọi Hàm (Call Graph)

```mermaid
flowchart TD
    MCPReq["POST /mcp tools/call"] --> Dispatch{"Tool Name?"}
    Dispatch -->|"get_user_profile"| Val1["1. normalizeExternalUserId(args.telegramId)"]
    Dispatch -->|"update_user_profile"| Val2["1. normalizeExternalUserId + Validate bounds (UserProfileConfig)"]
    Dispatch -->|"verify_legal_citations"| Verify["CitationVerifier + persistVerifiedTurn(sessionId, telegramId)"]

    Val1 -->|"Valid"| StoreGet["userProfileStore.getProfile(id, channel)"]
    StoreGet -->|"Found / Not Found"| Res1["toToolResult({ found, profile })"]

    Val2 -->|"Valid"| StoreUpsert["userProfileStore.upsertProfile(sanitizedInput)"]
    StoreUpsert --> Res2["toToolResult({ updated: true, profile })"]

    Verify -->|"sessionStore present"| FindExt["sessionStore.findSessionByExternalKey(telegramId, sessionId)"]
    FindExt -->|"Miss"| CreateSess["sessionStore.createSession(title, undefined, externalMeta)"]
    FindExt -->|"Hit"| AppendMsg["sessionStore.appendMessage(user + assistant)"]
    CreateSess --> AppendMsg

    Val1 -. "Invalid telegramId" .-> Err["toToolResult({ error }, isError=true)"]
    Val2 -. "Invalid / Exceeds bounds" .-> Err
```
