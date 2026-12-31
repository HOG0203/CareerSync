// ==============================================================================
// src/app/(dashboard)/teaching-support/timetable-builder/mock/mock-data.ts
// DB 연결 없이 v2.0 UI/UX를 검증하기 위한 실전 학교 목업 데이터
// ==============================================================================

import { getAutoLabColor } from '@/lib/timetable-builder/constants';
import {
  FixedBlockConfig,
  StudioBootstrapData,
  TbAssignment,
  TbClass,
  TbCurriculumItem,
  TbDepartment,
  TbExceptionDoc,
  TbRoom,
  TbSlot,
  TbTeacher,
  TbTerm,
} from '@/lib/timetable-builder/types';

export type MockRoleKey = 'admin' | 'electric_head' | 'pe_head' | 'korean_head' | 'general_teacher';

export const MOCK_ROLE_PRESETS: {
  key: MockRoleKey;
  label: string;
  desc: string;
  userName: string;
  isAdmin: boolean;
}[] = [
  { key: 'admin', label: '수업계 (관리자)', desc: '기초설정 · 교육과정 배분 · 종합점검 · 협의조정', userName: '수업담당', isAdmin: true },
  { key: 'electric_head', label: '스마트전기과 부장', desc: '전공 2탭(교사·시수 배정 ↔ 시간표 배치)', userName: '박전기', isAdmin: false },
  { key: 'pe_head', label: '체육 부장', desc: '체육 공간(수용 2반) · 전 학년 체육 배치', userName: '강체육', isAdmin: false },
  { key: 'korean_head', label: '국어(보통교과) 부장', desc: '타이핑 0글자 보통교과 인라인 배정표', userName: '김미경A', isAdmin: false },
  { key: 'general_teacher', label: '미지정 일반교사', desc: '작성 중 시간표 열람 차단 확인', userName: '이호중', isAdmin: false },
];

export const DEFAULT_MOCK_FIXED_BLOCKS: FixedBlockConfig[] = [
  { id: 'fb-autonomy', day: '월', periods: [1], label: '자율·자치', grades: [1, 2, 3], blockType: 'homeroom' },
  { id: 'fb-club', day: '금', periods: [6], label: '동아리', grades: [1, 2, 3], blockType: 'common' },
];

export const DEFAULT_MOCK_ROLE_CREDITS: Record<string, number> = {
  담임: 1.5,
  동아리: 0.5,
  교무부장: 10,
  수석교사: 8.5,
  전문부장: 14,
  산학협력부장: 14,
};

export function createInitialMockData(): StudioBootstrapData {
  const termId = 'mock-term-2026-1';
  const term: TbTerm = {
    id: termId,
    academic_year: 2026,
    semester: 1,
    title: '2026학년도 1학기 (v2.0 목업)',
    status: 'draft',
    period_config: [
      { key: '월', periods: 7 },
      { key: '화', periods: 7 },
      { key: '수', periods: 6 },
      { key: '목', periods: 6 },
      { key: '금', periods: 6 },
    ],
    fixed_blocks: DEFAULT_MOCK_FIXED_BLOCKS,
    role_credits: DEFAULT_MOCK_ROLE_CREDITS,
    rules: {
      maxConsecutiveHours: 4,
      theoryConsecutiveRule: 'block',
      lunchAfterPeriod: 4,
      lunchBoundaryRule: 'warn',
    },
    is_active: true,
    created_at: '2026-02-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
  };

  const deptSpecs: { name: string; cat: TbDepartment['category']; head: string; phone: string; status?: TbDepartment['submission_status']; clubQuota?: number }[] = [
    { name: '자동화기계과', cat: 'specialized', head: '한기계', phone: '010-1111-1001', status: 'submitted', clubQuota: 2 },
    { name: '친환경자동차과', cat: 'specialized', head: '김자동차', phone: '010-1111-1002', clubQuota: 1 },
    { name: '스마트공간과', cat: 'specialized', head: '이공간', phone: '010-1111-1003', clubQuota: 1 },
    { name: '스마트전기과', cat: 'specialized', head: '박전기', phone: '010-2222-3004', clubQuota: 2 },
    { name: '바이오화학과', cat: 'specialized', head: '정바이오', phone: '010-1111-1005', clubQuota: 1 },
    { name: '스마트융합섬유과', cat: 'specialized', head: '최섬유', phone: '010-1111-1006', clubQuota: 1 },
    { name: '체육', cat: 'pe', head: '강체육', phone: '010-3333-4001', clubQuota: 1 },
    { name: '국어', cat: 'general', head: '김미경A', phone: '010-4444-5001', clubQuota: 1 },
    { name: '수학', cat: 'general', head: '박수학', phone: '010-4444-5002', clubQuota: 1 },
    { name: '영어', cat: 'general', head: '최영어', phone: '010-4444-5003', clubQuota: 1 },
    { name: '한국사', cat: 'general', head: '정한국사', phone: '010-4444-5004' },
    { name: '통합사회', cat: 'general', head: '강통사', phone: '010-4444-5005' },
    { name: '통합과학', cat: 'general', head: '조통과', phone: '010-4444-5006' },
    { name: '음악', cat: 'general', head: '한음악', phone: '010-4444-5007' },
    { name: '미술', cat: 'general', head: '서미술', phone: '010-4444-5008' },
  ];

  const departments: TbDepartment[] = deptSpecs.map((d, idx) => ({
    id: `dept-${idx + 1}`,
    term_id: termId,
    name: d.name,
    category: d.cat,
    head_teacher_name: d.head,
    head_teacher_phone: d.phone,
    submission_status: d.status || 'draft',
    club_quota: d.clubQuota ?? 0,
    notes: '',
    sort_order: idx + 1,
  }));

  const pal = (i: number) => {
    const c = getAutoLabColor(i);
    return { color_bg: c.bg, color_text: c.text, color_border: c.border };
  };

  const rooms: TbRoom[] = [
    { id: 'room-e1', term_id: termId, department_id: 'dept-4', name: '전기설비실습실', room_type: 'lab', capacity: 1, is_shared: false, ...pal(0) },
    { id: 'room-e2', term_id: termId, department_id: 'dept-4', name: 'PLC제어실', room_type: 'lab', capacity: 1, is_shared: false, ...pal(1) },
    { id: 'room-e3', term_id: termId, department_id: 'dept-4', name: '회로시뮬레이션실', room_type: 'lab', capacity: 1, is_shared: false, ...pal(2) },
    { id: 'room-sh', term_id: termId, department_id: null, name: '공동컴퓨터실', room_type: 'special', capacity: 1, is_shared: true, ...pal(3) },
    { id: 'room-m1', term_id: termId, department_id: 'dept-1', name: 'CNC가공실습실', room_type: 'lab', capacity: 1, is_shared: false, ...pal(4) },
    { id: 'room-pe1', term_id: termId, department_id: 'dept-7', name: '체육관', room_type: 'pe_space', capacity: 2, is_shared: false, ...pal(5) },
    { id: 'room-pe2', term_id: termId, department_id: 'dept-7', name: '운동장', room_type: 'pe_space', capacity: 2, is_shared: false, ...pal(6) },
  ];

  const teachers: TbTeacher[] = [
    { id: 't-1', term_id: termId, profile_id: 'p-1', name: '박전기', affiliation: '스마트전기과', teacher_type: 'regular', position_title: '전문부장', base_credit_limit: 14, homeroom_class: '전기2-1', club_credit: 0.5, phone: '010-2222-3004', match_status: 'linked', available_slots: null },
    { id: 't-2', term_id: termId, profile_id: 'p-2', name: '이호중', affiliation: '스마트전기과', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '전기1-1', club_credit: 0.5, phone: '010-2222-3011', match_status: 'linked', available_slots: null },
    { id: 't-3', term_id: termId, profile_id: 'p-3', name: '정회로', affiliation: '스마트전기과', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '전기3-1', club_credit: 0, phone: '010-2222-3012', match_status: 'linked', available_slots: null },
    { id: 't-4', term_id: termId, profile_id: null, name: '최산학', affiliation: '스마트전기과', teacher_type: 'industry', position_title: '', base_credit_limit: 10, homeroom_class: '', club_credit: 0, phone: '010-2222-3013', match_status: 'unlinked', available_slots: null },
    { id: 't-5', term_id: termId, profile_id: null, name: '전기초빙(가배정)', affiliation: '스마트전기과', teacher_type: 'placeholder', position_title: '', base_credit_limit: 14, homeroom_class: '', club_credit: 0, phone: '', match_status: 'placeholder', available_slots: null },
    { id: 't-6', term_id: termId, profile_id: 'p-6', name: '한기계', affiliation: '자동화기계과', teacher_type: 'regular', position_title: '전문부장', base_credit_limit: 14, homeroom_class: '기계1-1', club_credit: 0.5, phone: '010-1111-1001', match_status: 'linked', available_slots: null },
    { id: 't-7', term_id: termId, profile_id: 'p-7', name: '강체육', affiliation: '체육', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '', club_credit: 0.5, phone: '010-3333-4001', match_status: 'linked', available_slots: null },
    { id: 't-8', term_id: termId, profile_id: 'p-8', name: '윤체육', affiliation: '체육', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '섬유2-1', club_credit: 0, phone: '010-3333-4002', match_status: 'linked', available_slots: null },
    { id: 't-9', term_id: termId, profile_id: 'p-9', name: '김미경A', affiliation: '국어', teacher_type: 'regular', position_title: '교무부장', base_credit_limit: 10, homeroom_class: '전기1-2', club_credit: 0, phone: '010-4444-5001', match_status: 'linked', available_slots: null },
    { id: 't-10', term_id: termId, profile_id: 'p-10', name: '김미경B', affiliation: '국어', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '', club_credit: 0.5, phone: '010-4444-5009', match_status: 'linked', available_slots: null },
    { id: 't-11', term_id: termId, profile_id: 'p-11', name: '박수학', affiliation: '수학', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '', club_credit: 0.5, phone: '010-4444-5002', match_status: 'linked', available_slots: null },
    { id: 't-12', term_id: termId, profile_id: 'p-12', name: '최영어', affiliation: '영어', teacher_type: 'regular', position_title: '', base_credit_limit: 18, homeroom_class: '', club_credit: 0, phone: '010-4444-5003', match_status: 'linked', available_slots: null },
  ];

  const classSpecs: { dept: string; prefix: string; count: number }[] = [
    { dept: '자동화기계과', prefix: '기계', count: 5 },
    { dept: '친환경자동차과', prefix: '자동차', count: 2 },
    { dept: '스마트공간과', prefix: '공간', count: 2 },
    { dept: '스마트전기과', prefix: '전기', count: 2 },
    { dept: '바이오화학과', prefix: '화공', count: 2 },
    { dept: '스마트융합섬유과', prefix: '섬유', count: 1 },
  ];

  const classes: TbClass[] = [];
  let classSeq = 1;
  for (const spec of classSpecs) {
    for (const grade of [1, 2, 3]) {
      for (let num = 1; num <= spec.count; num++) {
        const code = `${spec.prefix}${grade}-${num}`;
        let courseType = '일반';
        if (spec.dept === '자동화기계과' && grade >= 2) {
          if (num === 1) courseType = '도제';
          else if (num === 2 || num === 3) courseType = '스마트제조';
          else courseType = '스마트제어';
        } else if (spec.dept === '친환경자동차과' && grade === 3) {
          courseType = num === 1 ? '자동차정비' : '군수송정비';
        }
        classes.push({
          id: `c-${classSeq++}`,
          term_id: termId,
          class_code: code,
          normalized_code: code,
          grade,
          class_num: num,
          department_name: spec.dept,
          course_type: courseType,
        });
      }
    }
  }

  const curriculumItems: TbCurriculumItem[] = [
    {
      id: 'ci-1', term_id: termId, grade: 1, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기1-1', '전기1-2'], subject_category: '전공실무', lesson_type: '실습',
      subject_name: '전기설비', short_name: '전기설비', weekly_hours: 6, weekly_slots: 6,
      is_co_teaching: false, max_consecutive_hours: 3, consecutive_override_reason: '', elective_group: '',
      ncs_units: [{ name: '배선공사', code: '1901010101' }, { name: '동력설비공사', code: '1901010104' }],
      default_room_id: 'room-e1',
    },
    {
      id: 'ci-2', term_id: termId, grade: 1, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기1-1', '전기1-2'], subject_category: '전공일반', lesson_type: '이론',
      subject_name: '전기회로', short_name: '전기회로', weekly_hours: 3, weekly_slots: 3,
      is_co_teaching: false, max_consecutive_hours: 1, consecutive_override_reason: '', elective_group: '',
      ncs_units: [], default_room_id: null,
    },
    {
      id: 'ci-3', term_id: termId, grade: 2, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기2-1'], subject_category: '전공실무', lesson_type: '실습',
      subject_name: 'PLC제어', short_name: 'PLC제어', weekly_hours: 4, weekly_slots: 4,
      is_co_teaching: false, max_consecutive_hours: 4, consecutive_override_reason: '', elective_group: '',
      ncs_units: [{ name: 'PLC프로그램작성', code: '1901030201' }], default_room_id: 'room-e2',
    },
    {
      id: 'ci-4', term_id: termId, grade: 3, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기3-1'], subject_category: '전공실무', lesson_type: '실습',
      subject_name: '전기응용실무', short_name: '전기응용', weekly_hours: 6, weekly_slots: 6,
      is_co_teaching: false, max_consecutive_hours: 3, consecutive_override_reason: '', elective_group: '',
      ncs_units: [{ name: '자동제어시스템운용', code: '1901030302' }], default_room_id: 'room-e3',
    },
    {
      id: 'ci-5', term_id: termId, grade: 3, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기3-1'], subject_category: '전공실무', lesson_type: '이론+실습',
      subject_name: '로봇제어선택', short_name: '로봇선택', weekly_hours: 4, weekly_slots: 4,
      is_co_teaching: false, max_consecutive_hours: 4, consecutive_override_reason: '', elective_group: '3학년선택A',
      ncs_units: [], default_room_id: 'room-e2',
    },
    {
      id: 'ci-6', term_id: termId, grade: 3, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기3-1'], subject_category: '전공실무', lesson_type: '이론+실습',
      subject_name: '스마트팩토리선택', short_name: '팩토리선택', weekly_hours: 4, weekly_slots: 4,
      is_co_teaching: false, max_consecutive_hours: 4, consecutive_override_reason: '', elective_group: '3학년선택A',
      ncs_units: [], default_room_id: 'room-sh',
    },
    {
      id: 'ci-7', term_id: termId, grade: 2, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['섬유2-1'], subject_category: '전공실무', lesson_type: '실습',
      subject_name: '기초전기전자(타과지원)', short_name: '기초전기', weekly_hours: 2, weekly_slots: 2,
      is_co_teaching: false, max_consecutive_hours: 2, consecutive_override_reason: '', elective_group: '',
      ncs_units: [], default_room_id: 'room-e3',
    },
    {
      id: 'ci-8', term_id: termId, grade: 1, department_name: '체육', course_type: '일반',
      target_classes: ['전기1-1', '전기1-2', '기계1-1'], subject_category: '보통', lesson_type: '실습',
      subject_name: '체육1', short_name: '체육1', weekly_hours: 2, weekly_slots: 2,
      is_co_teaching: false, max_consecutive_hours: 2, consecutive_override_reason: '', elective_group: '',
      ncs_units: [], default_room_id: 'room-pe1',
    },
    {
      id: 'ci-9', term_id: termId, grade: 1, department_name: '국어', course_type: '일반',
      target_classes: ['전기1-1', '전기1-2', '기계1-1'], subject_category: '보통', lesson_type: '이론',
      subject_name: '공통국어1', short_name: '국어1', weekly_hours: 4, weekly_slots: 4,
      is_co_teaching: false, max_consecutive_hours: 1, consecutive_override_reason: '', elective_group: '',
      ncs_units: [], default_room_id: null,
    },
    {
      id: 'ci-10', term_id: termId, grade: 1, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기1-1', '전기1-2'], subject_category: '전문공통', lesson_type: '이론',
      subject_name: '성공적인 직업생활', short_name: '성직생', weekly_hours: 2, weekly_slots: 2,
      is_co_teaching: false, max_consecutive_hours: 1, consecutive_override_reason: '', elective_group: '',
      ncs_units: [], default_room_id: null,
    },
    {
      id: 'ci-career', term_id: termId, grade: 1, department_name: '스마트전기과', course_type: '일반',
      target_classes: ['전기1-1', '전기1-2'], subject_category: '창체', lesson_type: '이론',
      subject_name: '진로활동', short_name: '진로', weekly_hours: 1, weekly_slots: 1,
      is_co_teaching: false, max_consecutive_hours: 1, consecutive_override_reason: '', elective_group: '',
      ncs_units: [], default_room_id: null,
    },
  ];

  const assignments: TbAssignment[] = [
    {
      id: 'asg-1', term_id: termId, curriculum_item_id: 'ci-1', department_name: '스마트전기과',
      class_code: '전기1-1', teacher_id: 't-2', co_teaching_group_id: null, subject_name: '전기설비',
      short_name: '전기설비', lesson_type: '실습', weekly_hours: 6, weekly_slots: 6,
      room_id: 'room-e1', ncs_units: [{ name: '배선공사', code: '1901010101' }], notes: '',
    },
    {
      id: 'asg-2', term_id: termId, curriculum_item_id: 'ci-1', department_name: '스마트전기과',
      class_code: '전기1-2', teacher_id: 't-1', co_teaching_group_id: null, subject_name: '전기설비',
      short_name: '전기설비', lesson_type: '실습', weekly_hours: 6, weekly_slots: 6,
      room_id: 'room-e1', ncs_units: [{ name: '동력설비공사', code: '1901010104' }], notes: '',
    },
    {
      id: 'asg-3', term_id: termId, curriculum_item_id: 'ci-3', department_name: '스마트전기과',
      class_code: '전기2-1', teacher_id: 't-1', co_teaching_group_id: null, subject_name: 'PLC제어',
      short_name: 'PLC제어', lesson_type: '실습', weekly_hours: 4, weekly_slots: 4,
      room_id: 'room-e2', ncs_units: [{ name: 'PLC프로그램작성', code: '1901030201' }], notes: '',
    },
    {
      id: 'asg-4', term_id: termId, curriculum_item_id: 'ci-8', department_name: '체육',
      class_code: '전기1-1', teacher_id: 't-7', co_teaching_group_id: null, subject_name: '체육1',
      short_name: '체육1', lesson_type: '실습', weekly_hours: 2, weekly_slots: 2,
      room_id: 'room-pe1', ncs_units: [], notes: '',
    },
    {
      id: 'asg-5', term_id: termId, curriculum_item_id: 'ci-9', department_name: '국어',
      class_code: '전기1-1', teacher_id: 't-9', co_teaching_group_id: null, subject_name: '공통국어1',
      short_name: '국어1', lesson_type: '이론', weekly_hours: 4, weekly_slots: 4,
      room_id: null, ncs_units: [], notes: '',
    },
  ];

  const slots: TbSlot[] = [
    {
      id: 'slot-1', term_id: termId, day_of_week: '화', period: 1, assignment_id: 'asg-1',
      teacher_id: 't-2', department_name: '스마트전기과', class_code: '전기1-1', subject_name: '전기설비',
      short_name: '전기설비', lesson_type: '실습', room_id: 'room-e1', co_teaching_group_id: null,
      elective_group: '', is_locked: false, locked_by: null, updated_by: '박전기', updated_at: '2026-02-01T00:00:00Z',
    },
    {
      id: 'slot-2', term_id: termId, day_of_week: '화', period: 2, assignment_id: 'asg-1',
      teacher_id: 't-2', department_name: '스마트전기과', class_code: '전기1-1', subject_name: '전기설비',
      short_name: '전기설비', lesson_type: '실습', room_id: 'room-e1', co_teaching_group_id: null,
      elective_group: '', is_locked: false, locked_by: null, updated_by: '박전기', updated_at: '2026-02-01T00:00:00Z',
    },
    {
      id: 'slot-3', term_id: termId, day_of_week: '화', period: 3, assignment_id: 'asg-1',
      teacher_id: 't-2', department_name: '스마트전기과', class_code: '전기1-1', subject_name: '전기설비',
      short_name: '전기설비', lesson_type: '실습', room_id: 'room-e1', co_teaching_group_id: null,
      elective_group: '', is_locked: false, locked_by: null, updated_by: '박전기', updated_at: '2026-02-01T00:00:00Z',
    },
    {
      id: 'slot-4', term_id: termId, day_of_week: '목', period: 5, assignment_id: 'asg-3',
      teacher_id: 't-1', department_name: '스마트전기과', class_code: '전기2-1', subject_name: 'PLC제어',
      short_name: 'PLC제어', lesson_type: '실습', room_id: 'room-e2', co_teaching_group_id: null,
      elective_group: '', is_locked: false, locked_by: null, updated_by: '박전기', updated_at: '2026-02-01T00:00:00Z',
    },
    {
      id: 'slot-5', term_id: termId, day_of_week: '목', period: 6, assignment_id: 'asg-3',
      teacher_id: 't-1', department_name: '스마트전기과', class_code: '전기2-1', subject_name: 'PLC제어',
      short_name: 'PLC제어', lesson_type: '실습', room_id: 'room-e2', co_teaching_group_id: null,
      elective_group: '', is_locked: false, locked_by: null, updated_by: '박전기', updated_at: '2026-02-01T00:00:00Z',
    },
  ];

  const exceptionDocs: TbExceptionDoc[] = [
    {
      id: 'ex-1', term_id: termId, curriculum_item_id: 'ci-4', department_name: '스마트전기과',
      teacher_ids: ['t-3'], teacher_names: '정회로', subject_name: '전기응용실무', target_classes: '전기3-1',
      weekly_hours: 6, requested_consecutive_hours: 5,
      reason_template: '국가기술자격 실기 대비 연속 실습',
      reason_detail: '전기기능사 실기 모의평가 5시간 연속 운영 필요',
      safety_measures: '실습 안전교육 10분 및 절연장갑 착용 확인',
      ncs_units: [{ name: '자동제어시스템운용', code: '1901030302' }],
      status: 'submitted', approved_by: null, approved_at: null, created_at: '2026-02-01T00:00:00Z',
    },
  ];

  return {
    term,
    terms: [term],
    departments,
    rooms,
    teachers,
    classes,
    curriculumItems,
    assignments,
    slots,
    exceptionDocs,
    profiles: [
      { id: 'p-1', full_name: '박전기', role: 'teacher', username: '박전기' },
      { id: 'p-2', full_name: '이호중', role: 'teacher', username: '이호중' },
      { id: 'p-3', full_name: '정회로', role: 'teacher', username: '정회로' },
      { id: 'p-6', full_name: '한기계', role: 'teacher', username: '한기계' },
      { id: 'p-7', full_name: '강체육', role: 'teacher', username: '강체육' },
      { id: 'p-9', full_name: '김미경', role: 'teacher', username: '김미경A' },
      { id: 'p-10', full_name: '김미경', role: 'teacher', username: '김미경B' },
    ],
  };
}
