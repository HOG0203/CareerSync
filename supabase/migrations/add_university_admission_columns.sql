-- 진학현황(대학교, 학과, 전공일치) 컬럼 추가
ALTER TABLE students
ADD COLUMN IF NOT EXISTS university_name TEXT,
ADD COLUMN IF NOT EXISTS university_department TEXT,
ADD COLUMN IF NOT EXISTS university_major_match TEXT;

COMMENT ON COLUMN students.university_name IS '진학 대학교명';
COMMENT ON COLUMN students.university_department IS '진학 학과명';
COMMENT ON COLUMN students.university_major_match IS '전공일치 여부 (O/X)';
