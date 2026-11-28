-- ============================================================================
-- 취업 다중 이력 정규화 테이블 (student_employment_histories) 생성 및 데이터 이관
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.student_employment_histories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    employment_order INTEGER NOT NULL DEFAULT 1,
    company TEXT NOT NULL,
    company_type TEXT,
    business_type TEXT DEFAULT '채용진행중',
    is_primary BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_employment_histories_student_id
    ON public.student_employment_histories (student_id);

CREATE INDEX IF NOT EXISTS idx_student_employment_histories_company
    ON public.student_employment_histories (company);

CREATE UNIQUE INDEX IF NOT EXISTS idx_student_employment_histories_primary_unique
    ON public.student_employment_histories (student_id)
    WHERE is_primary = true;

-- RLS 보안 정책 설정
ALTER TABLE public.student_employment_histories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all for authenticated users" ON public.student_employment_histories;
CREATE POLICY "Enable all for authenticated users"
    ON public.student_employment_histories FOR ALL
    USING (auth.role() = 'authenticated')
    WITH CHECK (auth.role() = 'authenticated');

COMMENT ON TABLE public.student_employment_histories IS '학생별 다중 취업 이력(1차, 2차...) 관리 테이블';
COMMENT ON COLUMN public.student_employment_histories.employment_order IS '취업 이력 차수 (1, 2, 3...)';
COMMENT ON COLUMN public.student_employment_histories.is_primary IS '대표 취업처 여부 (학생당 최대 1건)';

-- ============================================================================
-- 기존 student_employments 데이터 무손실 이관 (멱등성 보장)
-- ============================================================================
DO $$
DECLARE
    emp_row RECORD;
    arr JSONB;
    elem JSONB;
    idx INTEGER;
    valid_count INTEGER;
    has_primary BOOLEAN;
    clean_company TEXT;
    clean_company_type TEXT;
    clean_business_type TEXT;
    item_is_primary BOOLEAN;
BEGIN
    FOR emp_row IN
        SELECT e.id AS student_id, e.company, e.company_type, e.business_type, e.remarks
        FROM public.student_employments e
        INNER JOIN public.students s ON s.id = e.id
        WHERE NOT EXISTS (
            SELECT 1 FROM public.student_employment_histories h WHERE h.student_id = e.id
        )
    LOOP
        arr := NULL;

        IF emp_row.remarks IS NOT NULL AND btrim(emp_row.remarks) LIKE '[%' THEN
            BEGIN
                arr := btrim(emp_row.remarks)::jsonb;
            EXCEPTION WHEN OTHERS THEN
                arr := NULL;
            END;
        END IF;

        IF arr IS NOT NULL AND jsonb_typeof(arr) = 'array' AND jsonb_array_length(arr) > 0 THEN
            valid_count := 0;
            has_primary := false;

            -- 먼저 유효한 항목 중 is_primary가 이미 지정되어 있는지 확인
            FOR idx IN 0 .. jsonb_array_length(arr) - 1 LOOP
                elem := arr -> idx;
                clean_company := NULLIF(btrim(COALESCE(elem ->> 'company', '')), '');
                IF clean_company IS NOT NULL AND COALESCE((elem ->> 'is_primary')::boolean, false) THEN
                    has_primary := true;
                END IF;
            END LOOP;

            idx := 0;
            FOR elem IN SELECT * FROM jsonb_array_elements(arr) LOOP
                clean_company := NULLIF(btrim(COALESCE(elem ->> 'company', '')), '');
                IF clean_company IS NOT NULL THEN
                    valid_count := valid_count + 1;
                    clean_company_type := NULLIF(btrim(COALESCE(elem ->> 'company_type', '')), '');
                    clean_business_type := COALESCE(NULLIF(btrim(COALESCE(elem ->> 'business_type', '')), ''), '채용진행중');
                    item_is_primary := CASE
                        WHEN has_primary THEN COALESCE((elem ->> 'is_primary')::boolean, false)
                        ELSE (valid_count = 1)
                    END;

                    -- 혹시 JSON에 is_primary: true가 중복 저장되어 있었다면 첫 번째만 유지
                    IF item_is_primary THEN
                        UPDATE public.student_employment_histories
                        SET is_primary = false
                        WHERE student_id = emp_row.student_id AND is_primary = true;
                    END IF;

                    INSERT INTO public.student_employment_histories (
                        student_id,
                        employment_order,
                        company,
                        company_type,
                        business_type,
                        is_primary
                    ) VALUES (
                        emp_row.student_id,
                        COALESCE((elem ->> 'order')::integer, valid_count),
                        clean_company,
                        clean_company_type,
                        clean_business_type,
                        item_is_primary
                    );
                END IF;
            END LOOP;
        ELSIF NULLIF(btrim(COALESCE(emp_row.company, '')), '') IS NOT NULL THEN
            INSERT INTO public.student_employment_histories (
                student_id,
                employment_order,
                company,
                company_type,
                business_type,
                is_primary
            ) VALUES (
                emp_row.student_id,
                1,
                btrim(emp_row.company),
                NULLIF(btrim(COALESCE(emp_row.company_type, '')), ''),
                COALESCE(NULLIF(btrim(COALESCE(emp_row.business_type, '')), ''), '채용진행중'),
                true
            );
        END IF;
    END LOOP;
END $$;
