-- ============================================================================
-- 1. 중학교별 취업현황 조회 및 다중 이력 분리 DB RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_middle_school_employment_rows()
RETURNS TABLE (
    id TEXT,
    student_id UUID,
    original_student_id UUID,
    student_name TEXT,
    student_number TEXT,
    graduation_year INTEGER,
    major TEXT,
    class_info TEXT,
    middle_school TEXT,
    admission_rank_percentile TEXT,
    admission_type TEXT,
    special_notes TEXT,
    career_aspiration TEXT,
    is_desiring_employment TEXT,
    employment_status TEXT,
    company_type TEXT,
    business_type TEXT,
    company TEXT,
    remarks TEXT,
    latest_training_company TEXT,
    is_extra_emp BOOLEAN,
    employment_order INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH latest_training AS (
        SELECT DISTINCT ON (ft.student_id)
            ft.student_id,
            ft.company
        FROM public.field_training_records ft
        WHERE NULLIF(btrim(COALESCE(ft.company, '')), '') IS NOT NULL
        ORDER BY ft.student_id, ft.training_order DESC
    ),
    valid_histories AS (
        SELECT
            h.student_id,
            h.employment_order,
            h.company,
            h.company_type,
            h.business_type,
            COUNT(*) OVER (PARTITION BY h.student_id) AS hist_count,
            ROW_NUMBER() OVER (PARTITION BY h.student_id ORDER BY h.employment_order ASC, h.created_at ASC) AS rn
        FROM public.student_employment_histories h
        WHERE NULLIF(btrim(COALESCE(h.company, '')), '') IS NOT NULL
          AND COALESCE(btrim(h.business_type), '') NOT LIKE '%채용%'
          AND COALESCE(btrim(h.business_type), '') NOT IN ('미취업', '제외인정자')
    )
    -- 다중 취업 이력이 2건 이상인 학생: 행 분리(Row Split)
    SELECT
        s.id::text || '-emp-' || (vh.rn - 1)::text AS id,
        s.id AS student_id,
        s.id AS original_student_id,
        s.student_name,
        s.student_number,
        s.graduation_year,
        s.major,
        s.class_info,
        COALESCE(s.middle_school, '') AS middle_school,
        s.admission_rank_percentile::text AS admission_rank_percentile,
        s.admission_type,
        s.special_notes,
        s.career_aspiration,
        e.is_desiring_employment,
        e.employment_status,
        COALESCE(vh.company_type, e.company_type, '') AS company_type,
        COALESCE(vh.business_type, '취업') AS business_type,
        COALESCE(vh.company, '') AS company,
        '[' || COALESCE(vh.employment_order, vh.rn::integer)::text || '차 취업] ' || COALESCE(vh.company, '') AS remarks,
        lt.company AS latest_training_company,
        true AS is_extra_emp,
        COALESCE(vh.employment_order, vh.rn::integer) AS employment_order
    FROM public.students s
    LEFT JOIN public.student_employments e ON e.id = s.id
    LEFT JOIN latest_training lt ON lt.student_id = s.id
    INNER JOIN valid_histories vh ON vh.student_id = s.id AND vh.hist_count > 1

    UNION ALL

    -- 0~1건인 학생: 단일 행
    SELECT
        s.id::text AS id,
        s.id AS student_id,
        s.id AS original_student_id,
        s.student_name,
        s.student_number,
        s.graduation_year,
        s.major,
        s.class_info,
        COALESCE(s.middle_school, '') AS middle_school,
        s.admission_rank_percentile::text AS admission_rank_percentile,
        s.admission_type,
        s.special_notes,
        s.career_aspiration,
        e.is_desiring_employment,
        e.employment_status,
        COALESCE(vh.company_type, e.company_type) AS company_type,
        COALESCE(vh.business_type, e.business_type) AS business_type,
        COALESCE(vh.company, e.company) AS company,
        e.remarks,
        lt.company AS latest_training_company,
        false AS is_extra_emp,
        1 AS employment_order
    FROM public.students s
    LEFT JOIN public.student_employments e ON e.id = s.id
    LEFT JOIN latest_training lt ON lt.student_id = s.id
    LEFT JOIN valid_histories vh ON vh.student_id = s.id AND vh.hist_count = 1
    WHERE NOT EXISTS (
        SELECT 1 FROM valid_histories vh2 WHERE vh2.student_id = s.id AND vh2.hist_count > 1
    )
    ORDER BY graduation_year DESC NULLS LAST, major, class_info, student_number;
$$;

-- ============================================================================
-- 2. 대시보드 메인 통계용 슬림 조회 DB RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_dashboard_student_rows(
    p_graduation_year INTEGER,
    p_academic_year INTEGER DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    major TEXT,
    class_info TEXT,
    student_number TEXT,
    graduation_year INTEGER,
    career_aspiration TEXT,
    career_course TEXT,
    certificates JSONB,
    military_status TEXT,
    special_notes TEXT,
    business_type TEXT,
    company_type TEXT,
    employment_status TEXT,
    has_field_training TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        s.id,
        COALESCE(h.major, s.major) AS major,
        COALESCE(h.class_info, s.class_info) AS class_info,
        COALESCE(h.student_number, s.student_number) AS student_number,
        s.graduation_year,
        s.career_aspiration,
        s.career_course,
        s.certificates,
        s.military_status,
        s.special_notes,
        e.business_type,
        e.company_type,
        e.employment_status,
        CASE
            WHEN EXISTS (SELECT 1 FROM public.field_training_records ft WHERE ft.student_id = s.id)
            THEN 'O'
            ELSE ''
        END AS has_field_training
    FROM public.students s
    LEFT JOIN public.student_employments e ON e.id = s.id
    LEFT JOIN public.student_academic_history h
        ON h.student_id = s.id
        AND p_academic_year IS NOT NULL
        AND h.academic_year = p_academic_year
    WHERE s.graduation_year = p_graduation_year
    ORDER BY COALESCE(h.major, s.major), COALESCE(h.class_info, s.class_info), COALESCE(h.student_number, s.student_number);
$$;
