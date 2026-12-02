-- ==============================================================================
-- 주간교육활동 관리 (weekly_activities) 테이블, RLS 및 Storage 버킷 생성
-- ==============================================================================

-- 1. 주차 마스터 테이블
CREATE TABLE IF NOT EXISTS public.weekly_activity_weeks (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT        NOT NULL,
  start_date  DATE        NOT NULL,
  end_date    DATE        NOT NULL,
  life_goal   TEXT        NOT NULL DEFAULT '',
  is_active   BOOLEAN     NOT NULL DEFAULT FALSE,
  is_closed   BOOLEAN     NOT NULL DEFAULT FALSE,
  created_by  UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 동시에 1개의 주차만 활성(is_active = true)이 되도록 보장
CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_activity_weeks_single_active
  ON public.weekly_activity_weeks (is_active)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_weekly_activity_weeks_start_date
  ON public.weekly_activity_weeks (start_date DESC);

-- 2. 부서 마스터 테이블
CREATE TABLE IF NOT EXISTS public.weekly_activity_departments (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT        NOT NULL UNIQUE,
  sort_order  INTEGER     NOT NULL DEFAULT 0,
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weekly_activity_departments_sort
  ON public.weekly_activity_departments (sort_order ASC, name ASC);

-- 기본 28개 부서/학과/실 시드 데이터
INSERT INTO public.weekly_activity_departments (name, sort_order) VALUES
  ('교무기획부', 10),
  ('산학협력부', 20),
  ('교육연구부', 30),
  ('교육과정부', 40),
  ('생활안전부', 50),
  ('전문교육부', 60),
  ('방과후학교부', 70),
  ('인성학부모부', 80),
  ('환경예술부', 90),
  ('정보과학부', 100),
  ('체육보건부', 110),
  ('진로상담부', 120),
  ('학교발전부', 130),
  ('금형도제부', 140),
  ('학년부', 150),
  ('자동화기계과', 160),
  ('친환경자동차과', 170),
  ('스마트전기과', 180),
  ('스마트공간과', 190),
  ('바이오화학과', 200),
  ('스마트융합섬유과', 210),
  ('행정실', 220),
  ('학습도움실', 230),
  ('음악실', 240),
  ('영양사실', 250),
  ('인쇄실', 260),
  ('군특성화부', 270),
  ('미래직업교육부', 280)
ON CONFLICT (name) DO NOTHING;

-- 3. 부서별 주간 전달사항 테이블
CREATE TABLE IF NOT EXISTS public.weekly_activity_entries (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  week_id          UUID        NOT NULL REFERENCES public.weekly_activity_weeks(id) ON DELETE CASCADE,
  department_id    UUID        NOT NULL REFERENCES public.weekly_activity_departments(id) ON DELETE CASCADE,
  content_html     TEXT        NOT NULL DEFAULT '',
  updated_by       UUID        REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by_name  TEXT        NOT NULL DEFAULT '',
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_weekly_activity_entry_week_dept UNIQUE (week_id, department_id)
);

CREATE INDEX IF NOT EXISTS idx_weekly_activity_entries_week
  ON public.weekly_activity_entries (week_id);

-- 4. 첨부파일 메타데이터 테이블 (사진/자료)
CREATE TABLE IF NOT EXISTS public.weekly_activity_attachments (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id      UUID        NOT NULL REFERENCES public.weekly_activity_entries(id) ON DELETE CASCADE,
  kind          TEXT        NOT NULL CHECK (kind IN ('photo', 'doc')),
  file_name     TEXT        NOT NULL,
  storage_path  TEXT        NOT NULL,
  file_size     BIGINT      NOT NULL DEFAULT 0,
  mime_type     TEXT        NOT NULL DEFAULT 'application/octet-stream',
  sort_order    INTEGER     NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_weekly_activity_attachments_entry
  ON public.weekly_activity_attachments (entry_id, kind, sort_order);

-- ==============================================================================
-- RLS (Row Level Security) 정책
-- ==============================================================================
ALTER TABLE public.weekly_activity_weeks       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_activity_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_activity_entries     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_activity_attachments ENABLE ROW LEVEL SECURITY;

-- 주차: 교직원(admin, teacher) 조회 / admin 전체 관리
DROP POLICY IF EXISTS "weekly_weeks_staff_select" ON public.weekly_activity_weeks;
CREATE POLICY "weekly_weeks_staff_select" ON public.weekly_activity_weeks
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher')));

DROP POLICY IF EXISTS "weekly_weeks_admin_all" ON public.weekly_activity_weeks;
CREATE POLICY "weekly_weeks_admin_all" ON public.weekly_activity_weeks
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- 부서: 교직원 조회 / admin 전체 관리
DROP POLICY IF EXISTS "weekly_depts_staff_select" ON public.weekly_activity_departments;
CREATE POLICY "weekly_depts_staff_select" ON public.weekly_activity_departments
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher')));

DROP POLICY IF EXISTS "weekly_depts_admin_all" ON public.weekly_activity_departments;
CREATE POLICY "weekly_depts_admin_all" ON public.weekly_activity_departments
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- 전달사항: 교직원(admin, teacher) 조회/작성/수정/삭제
DROP POLICY IF EXISTS "weekly_entries_staff_all" ON public.weekly_activity_entries;
CREATE POLICY "weekly_entries_staff_all" ON public.weekly_activity_entries
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher')));

-- 첨부파일 메타: 교직원(admin, teacher) 조회/작성/수정/삭제
DROP POLICY IF EXISTS "weekly_attachments_staff_all" ON public.weekly_activity_attachments;
CREATE POLICY "weekly_attachments_staff_all" ON public.weekly_activity_attachments
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher')));

-- ==============================================================================
-- Storage 버킷 및 정책 (weekly-activity-files)
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('weekly-activity-files', 'weekly-activity-files', FALSE, 10485760)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "weekly_files_staff_select" ON storage.objects;
CREATE POLICY "weekly_files_staff_select" ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'weekly-activity-files'
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher'))
  );

DROP POLICY IF EXISTS "weekly_files_staff_insert" ON storage.objects;
CREATE POLICY "weekly_files_staff_insert" ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'weekly-activity-files'
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher'))
  );

DROP POLICY IF EXISTS "weekly_files_staff_delete" ON storage.objects;
CREATE POLICY "weekly_files_staff_delete" ON storage.objects
  FOR DELETE
  USING (
    bucket_id = 'weekly-activity-files'
    AND EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'teacher'))
  );
