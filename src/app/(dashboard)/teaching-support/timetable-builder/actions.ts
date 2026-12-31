'use server';

// ==============================================================================
// src/app/(dashboard)/teaching-support/timetable-builder/actions.ts
// Phase 1: 학기 기초 설정, 실습실 마스터, 교사 풀 연동, 표준 교육과정 업로드
// ==============================================================================

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/data';
import {
  DEFAULT_COMMON_GENERAL_SUBJECTS,
  DEFAULT_FIXED_BLOCKS,
  DEFAULT_PERIOD_CONFIG,
  DEFAULT_ROLE_CREDITS,
  extractGradeFromClassCode,
  getAutoLabColor,
  normalizeClassCode,
} from '@/lib/timetable-builder/constants';
import {
  DayPeriodConfig,
  DepartmentCategory,
  FixedBlockConfig,
  RoomType,
  StudioBootstrapData,
  TbTeacher,
  TeacherType,
} from '@/lib/timetable-builder/types';
import {
  ParsedCurriculumRow,
  ParsedTeacherRow,
} from '@/lib/timetable-builder/excel-templates';

const REVALIDATE_TARGET = '/teaching-support/timetable-builder';
const TB_BUILDER_TAG = 'tb_builder';
const TB_PROFILES_TAG = 'tb_profiles';

function revalidateBuilder(fullRefresh = false) {
  revalidateTag(TB_BUILDER_TAG);
  if (fullRefresh) {
    revalidatePath(REVALIDATE_TARGET);
  }
}

const getCachedStaffProfiles = unstable_cache(
  async () => {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role, username')
      .in('role', ['admin', 'teacher'])
      .order('full_name', { ascending: true });

    if (error) {
      console.error('Failed to fetch profiles for timetable builder:', error);
      return [];
    }
    return data || [];
  },
  ['tb-staff-profiles'],
  { revalidate: 300, tags: [TB_PROFILES_TAG] }
);

const getCachedTermBundle = unstable_cache(
  async (requestedTermId?: string) => {
    const supabase = createAdminClient();
    const { data: terms, error: termsError } = await supabase
      .from('tb_terms')
      .select('*')
      .order('academic_year', { ascending: false })
      .order('semester', { ascending: false });

    if (termsError) {
      if (termsError.code === '42P01' || termsError.message?.includes('does not exist')) {
        return { dbMissing: true as const, term: null, terms: [], departments: [], rooms: [], teachers: [], classes: [], curriculumItems: [], assignments: [], slots: [], exceptionDocs: [] };
      }
      throw termsError;
    }

    const termList = terms || [];
    const activeTerm =
      (requestedTermId ? termList.find((t) => t.id === requestedTermId) : null) ||
      termList.find((t) => t.is_active) ||
      termList[0] ||
      null;

    if (!activeTerm) {
      return { dbMissing: false as const, term: null, terms: termList, departments: [], rooms: [], teachers: [], classes: [], curriculumItems: [], assignments: [], slots: [], exceptionDocs: [] };
    }

    const [deptsRes, roomsRes, teachersRes, classesRes, currRes, assignRes, slotsRes, docsRes] =
      await Promise.all([
        supabase.from('tb_departments').select('*').eq('term_id', activeTerm.id).order('sort_order').order('created_at'),
        supabase.from('tb_rooms').select('*').eq('term_id', activeTerm.id).order('name'),
        supabase.from('tb_teachers').select('*').eq('term_id', activeTerm.id).order('name'),
        supabase.from('tb_classes').select('*').eq('term_id', activeTerm.id).order('grade').order('class_code'),
        supabase.from('tb_curriculum_items').select('*').eq('term_id', activeTerm.id).order('grade').order('department_name'),
        supabase.from('tb_assignments').select('*').eq('term_id', activeTerm.id).order('created_at'),
        supabase.from('tb_slots').select('*').eq('term_id', activeTerm.id),
        supabase.from('tb_exception_docs').select('*').eq('term_id', activeTerm.id).order('created_at', { ascending: false }),
      ]);

    return {
      dbMissing: false as const,
      term: activeTerm,
      terms: termList,
      departments: deptsRes.data || [],
      rooms: roomsRes.data || [],
      teachers: teachersRes.data || [],
      classes: classesRes.data || [],
      curriculumItems: currRes.data || [],
      assignments: assignRes.data || [],
      slots: slotsRes.data || [],
      exceptionDocs: docsRes.data || [],
    };
  },
  ['tb-term-bundle'],
  { revalidate: 60, tags: [TB_BUILDER_TAG] }
);

async function requireStaff() {
  const profile = await getCurrentUserProfile();
  if (!profile || profile.role === 'student') {
    throw new Error('교직원만 접근할 수 있습니다.');
  }
  return profile;
}

async function requireAdmin() {
  const profile = await requireStaff();
  if (profile.role !== 'admin') {
    throw new Error('수업계(관리자)만 실행할 수 있습니다.');
  }
  return profile;
}

/**
 * 스튜디오 초기 데이터 일괄 조회 (캐시 적용)
 */
export async function getTimetableBuilderBootstrap(
  requestedTermId?: string
): Promise<StudioBootstrapData> {
  await requireStaff();
  const [profiles, bundle] = await Promise.all([
    getCachedStaffProfiles(),
    getCachedTermBundle(requestedTermId),
  ]);

  if (bundle.dbMissing) {
    return {
      term: null,
      terms: [],
      departments: [],
      rooms: [],
      teachers: [],
      classes: [],
      curriculumItems: [],
      assignments: [],
      slots: [],
      exceptionDocs: [],
      profiles: [],
      dbMissing: true,
    };
  }

  // 미연결(unlinked) 교사 중 성명 또는 아이디가 1:1 일치하는 경우 일괄 자동 연결
  const teachersData = bundle.teachers.map((t) => ({ ...t }));
  const toAutoLink: { id: string; profileId: string }[] = [];
  for (const t of teachersData) {
    if (t.match_status === 'unlinked') {
      const matchedId = findUniqueProfileId(t.name, profiles);
      if (matchedId) {
        t.profile_id = matchedId;
        t.match_status = 'linked';
        toAutoLink.push({ id: t.id, profileId: matchedId });
      }
    }
  }

  if (toAutoLink.length > 0) {
    const supabase = createAdminClient();
    await Promise.all(
      toAutoLink.map((item) =>
        supabase
          .from('tb_teachers')
          .update({ profile_id: item.profileId, match_status: 'linked' })
          .eq('id', item.id)
      )
    );
    revalidateTag(TB_BUILDER_TAG);
  }

  return {
    term: bundle.term,
    terms: bundle.terms,
    departments: bundle.departments,
    rooms: bundle.rooms,
    teachers: teachersData,
    classes: bundle.classes,
    curriculumItems: bundle.curriculumItems,
    assignments: bundle.assignments,
    slots: bundle.slots,
    exceptionDocs: bundle.exceptionDocs,
    profiles,
  };
}

/**
 * 새 학기 생성 및 기본 학과 시드
 */
export async function createTermAction(input: {
  academicYear: number;
  semester: number;
  title: string;
}) {
  try {
    const profile = await requireAdmin();
    const supabase = createAdminClient();

    await supabase.from('tb_terms').update({ is_active: false }).eq('is_active', true);

    const { data: newTerm, error } = await supabase
      .from('tb_terms')
      .insert({
        academic_year: input.academicYear,
        semester: input.semester,
        title: input.title.trim(),
        status: 'draft',
        period_config: DEFAULT_PERIOD_CONFIG,
        fixed_blocks: DEFAULT_FIXED_BLOCKS,
        role_credits: DEFAULT_ROLE_CREDITS,
        is_active: true,
        created_by: profile.id,
      })
      .select()
      .single();

    if (error) throw error;

    // 기본 학과/교과 그룹 시드 (전공 6 + 체육 + 공통 보통교과 6)
    const defaultDepts: { name: string; category: DepartmentCategory; sort_order: number }[] = [
      { name: '자동화기계과', category: 'specialized', sort_order: 10 },
      { name: '친환경자동차과', category: 'specialized', sort_order: 20 },
      { name: '스마트공간과', category: 'specialized', sort_order: 30 },
      { name: '스마트전기과', category: 'specialized', sort_order: 40 },
      { name: '바이오화학과', category: 'specialized', sort_order: 50 },
      { name: '스마트융합섬유과', category: 'specialized', sort_order: 60 },
      { name: '체육', category: 'pe', sort_order: 70 },
      ...DEFAULT_COMMON_GENERAL_SUBJECTS.map((subj, idx) => ({
        name: subj,
        category: 'general' as DepartmentCategory,
        sort_order: 80 + idx * 5,
      })),
    ];

    await supabase.from('tb_departments').insert(
      defaultDepts.map((d) => ({
        term_id: newTerm.id,
        name: d.name,
        category: d.category,
        sort_order: d.sort_order,
      }))
    );

    revalidateBuilder(true);
    return { success: true, termId: newTerm.id };
  } catch (err: any) {
    return { success: false, error: err.message || '학기 생성에 실패했습니다.' };
  }
}

/**
 * 기존 학기에 기본 보통교과(국어, 수학, 영어, 통합사회, 통합과학, 한국사) 일괄 추가
 */
export async function seedCommonGeneralDeptsAction(termId: string) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const payload = DEFAULT_COMMON_GENERAL_SUBJECTS.map((name, idx) => ({
      term_id: termId,
      name,
      category: 'general' as DepartmentCategory,
      sort_order: 80 + idx * 5,
    }));

    const { error } = await supabase
      .from('tb_departments')
      .upsert(payload, { onConflict: 'term_id,name', ignoreDuplicates: true });

    if (error) throw error;
    revalidateBuilder(true);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '공통 보통교과 추가 실패' };
  }
}

/**
 * 학기 기초 설정(교시, 고정 블록, 보직 기준 시수) 업데이트
 */
export async function updateTermConfigAction(input: {
  termId: string;
  periodConfig?: DayPeriodConfig[];
  fixedBlocks?: FixedBlockConfig[];
  roleCredits?: Record<string, number>;
}) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (input.periodConfig) patch.period_config = input.periodConfig;
    if (input.fixedBlocks) patch.fixed_blocks = input.fixedBlocks;
    if (input.roleCredits) patch.role_credits = input.roleCredits;

    const { error } = await supabase.from('tb_terms').update(patch).eq('id', input.termId);
    if (error) throw error;

    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '학기 설정 저장 실패' };
  }
}

/**
 * 학과/교과 대표 정보(부장교사, 연락처, 특이사항) 저장
 */
export async function upsertDepartmentAction(input: {
  termId: string;
  id?: string;
  name: string;
  category: DepartmentCategory;
  headTeacherName: string;
  headTeacherPhone: string;
  notes?: string;
}) {
  try {
    await requireStaff();
    const supabase = createAdminClient();
    const trimmedName = input.name.trim();

    // 기존 행 존재 여부 확인 (수정 시에는 기존 sort_order 유지, 신규 추가 시 맨 아래 배치)
    const { data: existing } = await supabase
      .from('tb_departments')
      .select('id, sort_order')
      .eq('term_id', input.termId)
      .eq('name', trimmedName)
      .maybeSingle();

    let sortOrder = existing?.sort_order;
    if (sortOrder === undefined) {
      const { data: lastRow } = await supabase
        .from('tb_departments')
        .select('sort_order')
        .eq('term_id', input.termId)
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();
      sortOrder = (lastRow?.sort_order ?? 100) + 10;
    }

    const payload = {
      term_id: input.termId,
      name: trimmedName,
      category: input.category,
      head_teacher_name: input.headTeacherName.trim(),
      head_teacher_phone: input.headTeacherPhone.trim(),
      notes: input.notes?.trim() ?? '',
      sort_order: sortOrder,
    };

    const { error } = input.id
      ? await supabase.from('tb_departments').update(payload).eq('id', input.id)
      : await supabase.from('tb_departments').upsert(payload, { onConflict: 'term_id,name' });

    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '학과 정보 저장 실패' };
  }
}

/**
 * 학과/교과 삭제 (수업계 관리자 전용)
 */
export async function deleteDepartmentAction(departmentId: string) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const { error } = await supabase.from('tb_departments').delete().eq('id', departmentId);
    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '학과/교과 삭제 실패' };
  }
}

/**
 * 학과/교과 순서 변경 (수업계 관리자 전용)
 */
export async function reorderDepartmentAction(
  termId: string,
  departmentId: string,
  direction: 'up' | 'down'
) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const { data: list, error: fetchErr } = await supabase
      .from('tb_departments')
      .select('id, sort_order')
      .eq('term_id', termId)
      .order('sort_order')
      .order('created_at');

    if (fetchErr) throw fetchErr;
    if (!list || list.length < 2) return { success: true };

    const idx = list.findIndex((d) => d.id === departmentId);
    if (idx === -1) return { success: false, error: '대상을 찾을 수 없습니다.' };

    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return { success: true };

    const reordered = [...list];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    const updates = reordered
      .map((item, i) => ({ id: item.id, nextOrder: (i + 1) * 10, prevOrder: item.sort_order }))
      .filter((u) => u.prevOrder !== u.nextOrder);

    await Promise.all(
      updates.map((u) =>
        supabase
          .from('tb_departments')
          .update({ sort_order: u.nextOrder })
          .eq('id', u.id)
      )
    );

    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '순서 변경 실패' };
  }
}

/**
 * 실습실/체육 공간 등록 (고대비 색상 자동 배정)
 */
export async function createRoomAction(input: {
  termId: string;
  departmentId: string | null;
  name: string;
  roomType: RoomType;
  capacity: number;
  isShared: boolean;
}) {
  try {
    await requireStaff();
    const supabase = createAdminClient();

    const { count } = await supabase
      .from('tb_rooms')
      .select('*', { count: 'exact', head: true })
      .eq('term_id', input.termId);

    const palette = getAutoLabColor(count || 0);

    const { error } = await supabase.from('tb_rooms').insert({
      term_id: input.termId,
      department_id: input.departmentId,
      name: input.name.trim(),
      room_type: input.roomType,
      capacity: Math.max(1, input.capacity),
      is_shared: input.isShared,
      color_bg: palette.bg,
      color_text: palette.text,
      color_border: palette.border,
    });

    if (error) throw error;
    revalidateBuilder(true);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '실습실 등록 실패' };
  }
}

export async function deleteRoomAction(roomId: string) {
  try {
    await requireStaff();
    const supabase = createAdminClient();
    const { error } = await supabase.from('tb_rooms').delete().eq('id', roomId);
    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '실습실 삭제 실패' };
  }
}

/**
 * 교사명(또는 아이디)으로 profiles 1:1 매칭 (동명이인 아이디 우선)
 */
function findUniqueProfileId(
  teacherName: string,
  profiles: { id: string; full_name: string | null; username: string | null }[]
): string | null {
  const key = teacherName.trim();
  if (!key) return null;

  // 1순위: 아이디(username) 일치 (동명이인 김미경A, 김미경B 등 구분용)
  const byUsername = profiles.filter((p) => (p.username || '').trim() === key);
  if (byUsername.length === 1) return byUsername[0].id;

  // 2순위: 성명(full_name) 유일 일치
  const byFullName = profiles.filter((p) => (p.full_name || '').trim() === key);
  if (byFullName.length === 1) return byFullName[0].id;

  return null;
}

/**
 * 수업 교사 풀 엑셀 일괄 업로드 (교사명/아이디 기반 profiles 자동 매칭, 이메일 없음)
 */
export async function importTeacherPoolAction(termId: string, rows: ParsedTeacherRow[]) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();

    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name, username, role')
      .in('role', ['admin', 'teacher']);

    const profileList = profiles || [];

    const payload = rows.map((r) => {
      const matchedId =
        r.teacherType !== 'placeholder'
          ? findUniqueProfileId(r.name, profileList)
          : null;
      return {
        term_id: termId,
        profile_id: matchedId,
        name: r.name.trim(),
        affiliation: r.affiliation,
        teacher_type: r.teacherType,
        position_title: r.positionTitle,
        homeroom_class: r.homeroomClass,
        club_credit: r.clubCredit,
        phone: r.phone,
        match_status:
          r.teacherType === 'placeholder'
            ? 'placeholder'
            : matchedId
              ? 'linked'
              : 'unlinked',
      };
    });

    const { error } = await supabase
      .from('tb_teachers')
      .upsert(payload, { onConflict: 'term_id,name' });

    if (error) throw error;
    revalidateBuilder(true);
    return {
      success: true,
      total: payload.length,
      linked: payload.filter((p) => p.match_status === 'linked').length,
      unlinked: payload.filter((p) => p.match_status !== 'linked').length,
    };
  } catch (err: any) {
    return { success: false, error: err.message || '교사 풀 업로드 실패' };
  }
}

/**
 * 미연결 교사 일괄 자동 재매칭 (성명 및 아이디 기준)
 */
export async function rematchUnlinkedTeachersAction(termId: string) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();

    const [{ data: teachers }, { data: profiles }] = await Promise.all([
      supabase
        .from('tb_teachers')
        .select('*')
        .eq('term_id', termId)
        .eq('match_status', 'unlinked'),
      supabase
        .from('profiles')
        .select('id, full_name, username, role')
        .in('role', ['admin', 'teacher']),
    ]);

    const profileList = profiles || [];
    let linkedCount = 0;

    for (const t of teachers || []) {
      const matchedId = findUniqueProfileId(t.name, profileList);
      if (matchedId) {
        await supabase
          .from('tb_teachers')
          .update({ profile_id: matchedId, match_status: 'linked' })
          .eq('id', t.id);
        linkedCount += 1;
      }
    }

    revalidateBuilder();
    return { success: true, linkedCount };
  } catch (err: any) {
    return { success: false, error: err.message || '재매칭 실패' };
  }
}

/**
 * 직전 학기 수업 교사 풀 불러오기
 */
export async function copyTeachersFromPreviousTermAction(targetTermId: string, sourceTermId: string) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const { data: prevTeachers, error: fetchErr } = await supabase
      .from('tb_teachers')
      .select('*')
      .eq('term_id', sourceTermId);

    if (fetchErr) throw fetchErr;
    if (!prevTeachers || prevTeachers.length === 0) {
      return { success: false, error: '직전 학기에 등록된 교사가 없습니다.' };
    }

    const payload = prevTeachers.map((t: TbTeacher) => ({
      term_id: targetTermId,
      profile_id: t.profile_id,
      name: t.name,
      affiliation: t.affiliation,
      teacher_type: t.teacher_type,
      position_title: t.position_title,
      base_credit_limit: t.base_credit_limit,
      homeroom_class: t.homeroom_class,
      club_credit: t.club_credit,
      phone: t.phone,
      match_status: t.match_status,
    }));

    const { error } = await supabase
      .from('tb_teachers')
      .upsert(payload, { onConflict: 'term_id,name' });

    if (error) throw error;
    revalidateBuilder(true);
    return { success: true, count: payload.length };
  } catch (err: any) {
    return { success: false, error: err.message || '불러오기 실패' };
  }
}

/**
 * 개별 교사 추가 / 가배정 교사를 실제 사용자 계정(profile_id)에 연결(지연 연동)
 */
export async function upsertTeacherAction(input: {
  termId: string;
  id?: string;
  name: string;
  affiliation: string;
  teacherType: TeacherType;
  profileId?: string | null;
  positionTitle?: string;
  homeroomClass?: string;
  clubCredit?: number;
  phone?: string;
}) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const matchStatus = input.profileId
      ? 'linked'
      : input.teacherType === 'placeholder'
        ? 'placeholder'
        : 'unlinked';

    const payload = {
      term_id: input.termId,
      name: input.name.trim(),
      affiliation: input.affiliation.trim(),
      teacher_type: input.profileId && input.teacherType === 'placeholder' ? 'regular' : input.teacherType,
      profile_id: input.profileId || null,
      position_title: input.positionTitle?.trim() || '',
      homeroom_class: input.homeroomClass?.trim() || '',
      club_credit: input.clubCredit || 0,
      phone: input.phone?.trim() || '',
      match_status: matchStatus,
    };

    const { error } = input.id
      ? await supabase.from('tb_teachers').update(payload).eq('id', input.id)
      : await supabase.from('tb_teachers').upsert(payload, { onConflict: 'term_id,name' });

    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '교사 저장 실패' };
  }
}

/**
 * 교사 풀에서 개별 교사 삭제 (수업계 관리자 전용)
 */
export async function deleteTeacherAction(teacherId: string) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();
    const { error } = await supabase.from('tb_teachers').delete().eq('id', teacherId);
    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '교사 삭제 실패' };
  }
}

/**
 * 표준 교육과정 양식 업로드 & 정규화 학반 자동 생성
 */
export async function importCurriculumAction(termId: string, rows: ParsedCurriculumRow[]) {
  try {
    await requireAdmin();
    const supabase = createAdminClient();

    // 기존 교육과정 항목 교체 (또는 추후 병합 옵션 가능)
    await supabase.from('tb_curriculum_items').delete().eq('term_id', termId);

    const payload = rows.map((r) => ({
      term_id: termId,
      grade: r.grade,
      department_name: r.departmentName,
      course_type: r.courseType,
      target_classes: r.targetClasses,
      subject_category: r.subjectCategory,
      lesson_type: r.lessonType,
      subject_name: r.subjectName,
      short_name: r.shortName,
      weekly_hours: r.weeklyHours,
      weekly_slots: r.weeklySlots,
      is_co_teaching: r.isCoTeaching,
      max_consecutive_hours: 4,
      elective_group: r.electiveGroup,
      ncs_units: r.ncsUnits,
    }));

    const { error } = await supabase.from('tb_curriculum_items').insert(payload);
    if (error) throw error;

    // 학반 마스터 자동 추출 및 정규화 등록
    const classSet = new Map<string, { classCode: string; dept: string; course: string; grade: number }>();
    rows.forEach((r) => {
      r.targetClasses.forEach((cls) => {
        if (!classSet.has(cls)) {
          classSet.set(cls, {
            classCode: cls,
            dept: r.departmentName,
            course: r.courseType,
            grade: extractGradeFromClassCode(cls) || r.grade,
          });
        }
      });
    });

    if (classSet.size > 0) {
      const classPayload = Array.from(classSet.values()).map((c) => {
        const norm = normalizeClassCode(c.classCode);
        const parts = norm.split('-');
        return {
          term_id: termId,
          class_code: c.classCode,
          normalized_code: norm,
          grade: c.grade,
          class_num: Number(parts[1] || 1),
          department_name: c.dept,
          course_type: c.course,
        };
      });

      await supabase
        .from('tb_classes')
        .upsert(classPayload, { onConflict: 'term_id,class_code' });
    }

    revalidateBuilder(true);
    return { success: true, itemsCount: payload.length, classesCount: classSet.size };
  } catch (err: any) {
    return { success: false, error: err.message || '교육과정 업로드 실패' };
  }
}
