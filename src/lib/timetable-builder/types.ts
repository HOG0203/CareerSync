// ==============================================================================
// src/lib/timetable-builder/types.ts
// 웹 기반 시간표 작성 시스템 공통 타입 정의
// ==============================================================================

export type TermStatus = 'draft' | 'preliminary' | 'trial' | 'final';
export type DepartmentCategory = 'specialized' | 'pe' | 'general';
export type SubmissionStatus = 'draft' | 'submitted' | 'locked';
export type RoomType = 'lab' | 'pe_space' | 'special';
export type TeacherType = 'regular' | 'contract' | 'lecturer' | 'industry' | 'placeholder';
export type MatchStatus = 'linked' | 'unlinked' | 'placeholder';
export type SubjectCategory = '보통' | '전문공통' | '전공일반' | '전공실무' | '창체';
export type LessonType = '이론' | '실습' | '이론+실습' | '고정블록';
export type DayKey = '월' | '화' | '수' | '목' | '금';

export interface DayPeriodConfig {
  key: DayKey;
  periods: number;
}

export interface FixedBlockConfig {
  id: string;
  day: DayKey;
  period?: number;
  periods?: number[];
  label: string;
  grades: number[];
  blockType?: 'common' | 'homeroom' | 'elective';
  departments?: string[];
}

export interface TermRulesConfig {
  maxConsecutiveHours: number;
  theoryConsecutiveRule: 'block' | 'warn' | 'allow';
  lunchAfterPeriod: number;
  lunchBoundaryRule: 'warn' | 'block' | 'allow';
}

export interface NcsUnit {
  name: string;
  code: string;
}

export interface TbTerm {
  id: string;
  academic_year: number;
  semester: number;
  title: string;
  status: TermStatus;
  period_config: DayPeriodConfig[];
  fixed_blocks: FixedBlockConfig[];
  role_credits: Record<string, number>;
  rules?: TermRulesConfig;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface TbDepartment {
  id: string;
  term_id: string;
  name: string;
  category: DepartmentCategory;
  head_teacher_profile_id?: string | null;
  head_teacher_name: string;
  head_teacher_phone: string;
  submission_status: SubmissionStatus;
  club_quota?: number;
  notes: string;
  sort_order: number;
}

export interface TbRoom {
  id: string;
  term_id: string;
  department_id: string | null;
  name: string;
  room_type: RoomType;
  capacity: number;
  is_shared: boolean;
  color_bg: string;
  color_text: string;
  color_border: string;
}

export interface TbTeacher {
  id: string;
  term_id: string;
  profile_id: string | null;
  name: string;
  affiliation: string;
  teacher_type: TeacherType;
  position_title: string;
  base_credit_limit: number | null;
  homeroom_class: string;
  club_credit: number;
  phone: string;
  match_status: MatchStatus;
  available_slots: Record<string, number[]> | null;
}

export interface TbClass {
  id: string;
  term_id: string;
  class_code: string;
  normalized_code: string;
  grade: number;
  class_num: number;
  department_name: string;
  course_type: string;
}

export interface TbCurriculumItem {
  id: string;
  term_id: string;
  grade: number;
  department_name: string;
  course_type: string;
  target_classes: string[];
  subject_category: SubjectCategory;
  lesson_type: LessonType;
  subject_name: string;
  short_name: string;
  weekly_hours: number;
  weekly_slots: number;
  is_co_teaching: boolean;
  max_consecutive_hours: number;
  consecutive_override_reason: string;
  elective_group: string;
  ncs_units: NcsUnit[];
  default_room_id: string | null;
}

export interface TbAssignment {
  id: string;
  term_id: string;
  curriculum_item_id: string | null;
  department_name: string;
  class_code: string;
  teacher_id: string;
  co_teaching_group_id: string | null;
  subject_name: string;
  short_name: string;
  lesson_type: string;
  weekly_hours: number;
  weekly_slots: number;
  room_id: string | null;
  ncs_units: NcsUnit[];
  notes: string;
}

export interface TbSlot {
  id: string;
  term_id: string;
  day_of_week: DayKey;
  period: number;
  assignment_id: string | null;
  teacher_id: string;
  department_name: string;
  class_code: string;
  subject_name: string;
  short_name: string;
  lesson_type: string;
  room_id: string | null;
  co_teaching_group_id: string | null;
  elective_group: string;
  is_locked: boolean;
  locked_by: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface TbExceptionDoc {
  id: string;
  term_id: string;
  curriculum_item_id: string | null;
  department_name: string;
  teacher_ids: string[];
  teacher_names: string;
  subject_name: string;
  target_classes: string;
  weekly_hours: number;
  requested_consecutive_hours: number;
  reason_template: string;
  reason_detail: string;
  safety_measures: string;
  ncs_units: NcsUnit[];
  status: 'draft' | 'submitted' | 'approved' | 'rejected';
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface ConflictItem {
  type:
    | 'teacher'
    | 'class'
    | 'room'
    | 'fixed_block'
    | 'consecutive_limit'
    | 'theory_consecutive'
    | 'am_margin'
    | 'lunch_boundary'
    | 'same_day_theory';
  severity: 'error' | 'warning';
  badge?: string;
  message: string;
  ownerDept?: string;
  ownerTeacher?: string;
  ownerPhone?: string;
  ownerSubject?: string;
}

export interface StudioBootstrapData {
  term: TbTerm | null;
  terms: TbTerm[];
  departments: TbDepartment[];
  rooms: TbRoom[];
  teachers: TbTeacher[];
  classes: TbClass[];
  curriculumItems: TbCurriculumItem[];
  assignments: TbAssignment[];
  slots: TbSlot[];
  exceptionDocs: TbExceptionDoc[];
  profiles: { id: string; full_name: string; role: string; username: string }[];
  dbMissing?: boolean;
}
