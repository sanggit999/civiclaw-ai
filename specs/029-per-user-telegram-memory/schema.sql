-- =============================================================================
-- SCHEMA MIGRATION: SPECS-029 PER-USER TELEGRAM MEMORY & SESSION MAPPING
-- =============================================================================
-- Tuân thủ supabase-postgres-best-practices & SDD Domain Invariants:
-- - lowercase snake_case, UUID v4 gen_random_uuid()
-- - TIMESTAMPTZ utc timezone('utc', now())
-- - Idempotent DDL (CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS, DO $$)
-- - Partial B-tree indexes cho FK và cột nullable trên chat_sessions
-- - RLS nghiêm ngặt cho public.user_profiles: chỉ service_role được phép truy cập
-- =============================================================================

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

-- 2. Ràng buộc toàn vẹn dữ liệu (Idempotent DO blocks)
DO $$
BEGIN
    -- Ràng buộc duy nhất (channel, external_user_id) tự tạo B-tree unique index
    -- phục vụ tra cứu O(log N) và cô lập tuyệt đối từng người dùng
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_user_profiles_channel_external_id'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT uq_user_profiles_channel_external_id
            UNIQUE (channel, external_user_id);
    END IF;

    -- Whitelist kênh hợp lệ
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_user_profiles_channel'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT chk_user_profiles_channel
            CHECK (channel IN ('telegram', 'web', 'api'));
    END IF;

    -- external_user_id không rỗng và nằm trong giới hạn an toàn
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_user_profiles_external_user_id_valid'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT chk_user_profiles_external_user_id_valid
            CHECK (length(trim(external_user_id)) > 0 AND length(external_user_id) <= 128);
    END IF;

    -- Bảo đảm kiểu JSONB đúng cấu trúc object/array
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_user_profiles_profile_facts_object'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT chk_user_profiles_profile_facts_object
            CHECK (jsonb_typeof(profile_facts) = 'object');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_user_profiles_memory_notes_array'
          AND conrelid = 'public.user_profiles'::regclass
    ) THEN
        ALTER TABLE public.user_profiles
            ADD CONSTRAINT chk_user_profiles_memory_notes_array
            CHECK (jsonb_typeof(memory_notes) = 'array');
    END IF;
END $$;

-- Partial index cho khóa ngoại last_session_id (tối ưu ON DELETE SET NULL & JOIN)
CREATE INDEX IF NOT EXISTS idx_user_profiles_last_session
    ON public.user_profiles (last_session_id)
    WHERE last_session_id IS NOT NULL;

-- 3. Mở rộng chat_sessions để lưu ánh xạ người dùng & phiên ngoài bền vững
ALTER TABLE public.chat_sessions
    ADD COLUMN IF NOT EXISTS external_user_id TEXT NULL,
    ADD COLUMN IF NOT EXISTS external_session_key TEXT NULL;

-- Partial B-tree indexes: bỏ qua các phiên web cũ có external_user_id IS NULL
CREATE INDEX IF NOT EXISTS idx_chat_sessions_external_user
    ON public.chat_sessions (external_user_id, updated_at DESC)
    WHERE external_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_sessions_external_key
    ON public.chat_sessions (external_user_id, external_session_key)
    WHERE external_session_key IS NOT NULL;

-- 4. RLS nghiêm ngặt cho public.user_profiles (chỉ service_role truy cập qua Backend)
-- Tuyệt đối KHÔNG tạo policy USING (true) cho anon hay authenticated để tránh rò rỉ PII.
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on user_profiles" ON public.user_profiles;
CREATE POLICY "Service role full access on user_profiles"
    ON public.user_profiles
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

-- Phân quyền tối thiểu (Principle of Least Privilege)
REVOKE ALL ON TABLE public.user_profiles FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_profiles TO service_role;
