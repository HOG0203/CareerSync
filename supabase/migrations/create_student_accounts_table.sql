-- ============================================================================
-- 학생 계정 메타데이터 정규화 테이블 (student_accounts) 생성 및 데이터 이관
-- (기존 system_settings.student_accounts_store 단일 JSON 동시성 덮어쓰기 방지)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.student_accounts (
    student_id UUID PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
    auth_user_id UUID,
    is_custom_password BOOLEAN NOT NULL DEFAULT false,
    password_changed_at TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    login_count INTEGER NOT NULL DEFAULT 0,
    last_reset_at TIMESTAMPTZ,
    last_reset_by TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS 보안 정책 설정
ALTER TABLE public.student_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all for authenticated users" ON public.student_accounts;
CREATE POLICY "Enable all for authenticated users"
    ON public.student_accounts FOR ALL
    USING (auth.role() = 'authenticated')
    WITH CHECK (auth.role() = 'authenticated');

COMMENT ON TABLE public.student_accounts IS '학생 계정 메타데이터 테이블 (로그인 횟수, 커스텀 비밀번호 여부 등)';

-- ============================================================================
-- 기존 system_settings(student_accounts_store) JSON 데이터 무손실 이관
-- ============================================================================
DO $$
DECLARE
    store_val JSONB;
    kv RECORD;
    target_uuid UUID;
    auth_uuid UUID;
BEGIN
    SELECT value::jsonb INTO store_val
    FROM public.system_settings
    WHERE key = 'student_accounts_store'
    LIMIT 1;

    IF store_val IS NOT NULL AND jsonb_typeof(store_val) = 'object' THEN
        FOR kv IN SELECT key, value FROM jsonb_each(store_val) LOOP
            BEGIN
                target_uuid := kv.key::uuid;
            EXCEPTION WHEN OTHERS THEN
                target_uuid := NULL;
            END;

            IF target_uuid IS NOT NULL AND EXISTS (SELECT 1 FROM public.students WHERE id = target_uuid) THEN
                BEGIN
                    auth_uuid := NULLIF(btrim(COALESCE(kv.value ->> 'auth_user_id', '')), '')::uuid;
                EXCEPTION WHEN OTHERS THEN
                    auth_uuid := NULL;
                END;

                INSERT INTO public.student_accounts (
                    student_id,
                    auth_user_id,
                    is_custom_password,
                    password_changed_at,
                    last_login_at,
                    login_count,
                    last_reset_at,
                    last_reset_by
                ) VALUES (
                    target_uuid,
                    auth_uuid,
                    COALESCE((kv.value ->> 'is_custom_password')::boolean, false),
                    NULLIF(btrim(COALESCE(kv.value ->> 'password_changed_at', '')), '')::timestamptz,
                    NULLIF(btrim(COALESCE(kv.value ->> 'last_login_at', '')), '')::timestamptz,
                    COALESCE((kv.value ->> 'login_count')::integer, 0),
                    NULLIF(btrim(COALESCE(kv.value ->> 'last_reset_at', '')), '')::timestamptz,
                    NULLIF(btrim(COALESCE(kv.value ->> 'last_reset_by', '')), '')
                )
                ON CONFLICT (student_id) DO NOTHING;
            END IF;
        END LOOP;
    END IF;
END $$;
