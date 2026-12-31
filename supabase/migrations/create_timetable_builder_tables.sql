-- ==============================================================================
-- 웹 기반 시간표 작성 시스템 (Timetable Builder) 테이블 및 RLS 정책
-- ==============================================================================

-- 1. 학기 마스터 테이블
CREATE TABLE IF NOT EXISTS public.tb_terms (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year INTEGER     NOT NULL,
  semester      INTEGER     NOT NULL CHECK (semester IN (1, 2)),
  title         TEXT        NOT NULL,
  status        TEXT        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'preliminary', 'trial', 'final')),
  period_config JSONB       NOT NULL DEFAULT '[{"key":"월","periods":7},{"key":"화","periods":7},{"key":"수","periods":6},{"key":"목","periods":6},{"key":"금","periods":6}]'::jsonb,
  fixed_blocks  JSONB       NOT NULL DEFAULT '[{"id":"mon-1","day":"월","period":1,"label":"자율·자치","grades":[1,2,3]},{"id":"wed-1-4","day":"수","periods":[1,2,3,4],"label":"3학년 선택과목","grades":[3]},{"id":"fri-6","day":"금","period":6,"label":"동아리","grades":[1,2,3]}]'::jsonb,
  role_credits  JSONB       NOT NULL DEFAULT '{"교무부장":10,"전문부장":14,"산학협력부장":14,"수석교사":8.5,"담임":1.5,"동아리":0.5}'::jsonb,
  is_active     BOOLEAN     NOT NULL DEFAULT FALSE,
  created_by    UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tb_terms_single_active
  ON public.tb_terms (is_active)
  WHERE is_active = TRUE;

-- 2. 학과/교과 그룹 (사전 고정 대상 포함)
CREATE TABLE IF NOT EXISTS public.tb_departments (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id           UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  name                   TEXT        NOT NULL,
  category               TEXT        NOT NULL DEFAULT 'specialized' CHECK (category IN ('specialized', 'pe', 'general')),
  head_teacher_profile_id UUID       REFERENCES public.profiles(id) ON DELETE SET NULL,
  head_teacher_name      TEXT        NOT NULL DEFAULT '',
  head_teacher_phone TEXT       NOT NULL DEFAULT '',
  submission_status TEXT        NOT NULL DEFAULT 'draft' CHECK (submission_status IN ('draft', 'submitted', 'locked')),
  notes             TEXT        NOT NULL DEFAULT '',
  sort_order        INTEGER     NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (term_id, name)
);

-- 3. 실습실 / 체육 공간 마스터
CREATE TABLE IF NOT EXISTS public.tb_rooms (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id       UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  department_id UUID        REFERENCES public.tb_departments(id) ON DELETE SET NULL,
  name          TEXT        NOT NULL,
  room_type     TEXT        NOT NULL DEFAULT 'lab' CHECK (room_type IN ('lab', 'pe_space', 'special')),
  capacity      INTEGER     NOT NULL DEFAULT 1,
  is_shared     BOOLEAN     NOT NULL DEFAULT FALSE,
  color_bg      TEXT        NOT NULL DEFAULT '#E0F2FE',
  color_text    TEXT        NOT NULL DEFAULT '#0369A1',
  color_border  TEXT        NOT NULL DEFAULT '#7DD3FC',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (term_id, name)
);

-- 4. 학기별 수업 참여 교사 풀 (실무원/비수업 계정 제외, 지연 연동 지원)
CREATE TABLE IF NOT EXISTS public.tb_teachers (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id           UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  profile_id        UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  name              TEXT        NOT NULL,
  affiliation       TEXT        NOT NULL DEFAULT '',
  teacher_type      TEXT        NOT NULL DEFAULT 'regular' CHECK (teacher_type IN ('regular', 'contract', 'lecturer', 'industry', 'placeholder')),
  position_title    TEXT        NOT NULL DEFAULT '',
  base_credit_limit NUMERIC(4,1),
  homeroom_class    TEXT        NOT NULL DEFAULT '',
  club_credit       NUMERIC(3,1) NOT NULL DEFAULT 0,
  phone             TEXT        NOT NULL DEFAULT '',
  match_status      TEXT        NOT NULL DEFAULT 'unlinked' CHECK (match_status IN ('linked', 'unlinked', 'placeholder')),
  available_slots   JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (term_id, name)
);

CREATE INDEX IF NOT EXISTS idx_tb_teachers_profile ON public.tb_teachers (profile_id);

-- 5. 정규화 학반 마스터
CREATE TABLE IF NOT EXISTS public.tb_classes (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id         UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  class_code      TEXT        NOT NULL,
  normalized_code TEXT        NOT NULL,
  grade           INTEGER     NOT NULL CHECK (grade IN (1, 2, 3)),
  class_num       INTEGER     NOT NULL,
  department_name TEXT        NOT NULL DEFAULT '',
  course_type     TEXT        NOT NULL DEFAULT '일반',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (term_id, class_code)
);

-- 6. 표준 교육과정 업로드 항목
CREATE TABLE IF NOT EXISTS public.tb_curriculum_items (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id                     UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  grade                       INTEGER     NOT NULL CHECK (grade IN (1, 2, 3)),
  department_name             TEXT        NOT NULL,
  course_type                 TEXT        NOT NULL DEFAULT '일반',
  target_classes              JSONB       NOT NULL DEFAULT '[]'::jsonb,
  subject_category            TEXT        NOT NULL DEFAULT '전공실무' CHECK (subject_category IN ('보통', '전문공통', '전공일반', '전공실무', '창체')),
  lesson_type                 TEXT        NOT NULL DEFAULT '실습' CHECK (lesson_type IN ('이론', '실습', '이론+실습', '고정블록')),
  subject_name                TEXT        NOT NULL,
  short_name                  TEXT        NOT NULL DEFAULT '',
  weekly_hours                NUMERIC(4,1) NOT NULL,
  weekly_slots                INTEGER     NOT NULL,
  is_co_teaching              BOOLEAN     NOT NULL DEFAULT FALSE,
  max_consecutive_hours       INTEGER     NOT NULL DEFAULT 4,
  consecutive_override_reason TEXT        NOT NULL DEFAULT '',
  elective_group              TEXT        NOT NULL DEFAULT '',
  ncs_units                   JSONB       NOT NULL DEFAULT '[]'::jsonb,
  default_room_id             UUID        REFERENCES public.tb_rooms(id) ON DELETE SET NULL,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tb_curriculum_term ON public.tb_curriculum_items (term_id, department_name, grade);

-- 7. 교사별 시수 배정
CREATE TABLE IF NOT EXISTS public.tb_assignments (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id             UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  curriculum_item_id  UUID        REFERENCES public.tb_curriculum_items(id) ON DELETE SET NULL,
  department_name     TEXT        NOT NULL DEFAULT '',
  class_code          TEXT        NOT NULL,
  teacher_id          UUID        NOT NULL REFERENCES public.tb_teachers(id) ON DELETE CASCADE,
  co_teaching_group_id UUID,
  subject_name        TEXT        NOT NULL,
  short_name          TEXT        NOT NULL DEFAULT '',
  lesson_type         TEXT        NOT NULL DEFAULT '실습',
  weekly_hours        NUMERIC(4,1) NOT NULL,
  weekly_slots        INTEGER     NOT NULL,
  room_id             UUID        REFERENCES public.tb_rooms(id) ON DELETE SET NULL,
  ncs_units           JSONB       NOT NULL DEFAULT '[]'::jsonb,
  notes               TEXT        NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tb_assignments_term_teacher ON public.tb_assignments (term_id, teacher_id);

-- 8. 시간표 배치 슬롯
CREATE TABLE IF NOT EXISTS public.tb_slots (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id             UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  day_of_week         TEXT        NOT NULL CHECK (day_of_week IN ('월', '화', '수', '목', '금')),
  period              INTEGER     NOT NULL CHECK (period BETWEEN 1 AND 8),
  assignment_id       UUID        REFERENCES public.tb_assignments(id) ON DELETE CASCADE,
  teacher_id          UUID        NOT NULL REFERENCES public.tb_teachers(id) ON DELETE CASCADE,
  department_name     TEXT        NOT NULL DEFAULT '',
  class_code          TEXT        NOT NULL,
  subject_name        TEXT        NOT NULL,
  short_name          TEXT        NOT NULL DEFAULT '',
  lesson_type         TEXT        NOT NULL DEFAULT '실습',
  room_id             UUID        REFERENCES public.tb_rooms(id) ON DELETE SET NULL,
  co_teaching_group_id UUID,
  elective_group      TEXT        NOT NULL DEFAULT '',
  is_locked           BOOLEAN     NOT NULL DEFAULT FALSE,
  locked_by           UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by          UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- 동일 교시는 동일 교사 1개 수업만 허용 (DB 레벨 동시 편집 충돌 방지)
  UNIQUE (term_id, day_of_week, period, teacher_id)
);

CREATE INDEX IF NOT EXISTS idx_tb_slots_term_class ON public.tb_slots (term_id, class_code, day_of_week, period);
CREATE INDEX IF NOT EXISTS idx_tb_slots_term_room ON public.tb_slots (term_id, room_id, day_of_week, period);

-- 9. 연강 제한 예외(연장) 결재 사유서 초안
CREATE TABLE IF NOT EXISTS public.tb_exception_docs (
  id                        UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id                   UUID        NOT NULL REFERENCES public.tb_terms(id) ON DELETE CASCADE,
  curriculum_item_id        UUID        REFERENCES public.tb_curriculum_items(id) ON DELETE CASCADE,
  department_name           TEXT        NOT NULL DEFAULT '',
  teacher_ids               JSONB       NOT NULL DEFAULT '[]'::jsonb,
  teacher_names             TEXT        NOT NULL DEFAULT '',
  subject_name              TEXT        NOT NULL,
  target_classes            TEXT        NOT NULL DEFAULT '',
  weekly_hours              NUMERIC(4,1) NOT NULL DEFAULT 0,
  requested_consecutive_hours INTEGER   NOT NULL DEFAULT 5,
  reason_template           TEXT        NOT NULL DEFAULT '',
  reason_detail             TEXT        NOT NULL DEFAULT '',
  safety_measures           TEXT        NOT NULL DEFAULT '',
  ncs_units                 JSONB       NOT NULL DEFAULT '[]'::jsonb,
  status                    TEXT        NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
  approved_by               UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at               TIMESTAMPTZ,
  created_by                UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS 활성화 (Service Role Admin Client 중심 접근 + 인증된 교직원 읽기 허용)
ALTER TABLE public.tb_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_curriculum_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_exception_docs ENABLE ROW LEVEL SECURITY;
