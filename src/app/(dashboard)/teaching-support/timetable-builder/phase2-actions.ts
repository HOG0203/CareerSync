'use server';

// ==============================================================================
// src/app/(dashboard)/teaching-support/timetable-builder/phase2-actions.ts
// Phase 2: 시수배정, 실습/체육 고정 배치, 서버 충돌 재검증, 제출 잠금, 연강 예외 서류
// ==============================================================================

import { revalidatePath, revalidateTag } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/data';
import { evaluatePlacementConflicts } from '@/lib/timetable-builder/conflict-guard';
import { DayKey, NcsUnit, SubmissionStatus } from '@/lib/timetable-builder/types';

const REVALIDATE_TARGET = '/teaching-support/timetable-builder';

function revalidateBuilder(fullRefresh = false) {
  revalidateTag('tb_builder');
  if (fullRefresh) {
    revalidatePath(REVALIDATE_TARGET);
  }
}

async function requireStaff() {
  const profile = await getCurrentUserProfile();
  if (!profile || profile.role === 'student') {
    throw new Error('교직원만 접근할 수 있습니다.');
  }
  return profile;
}

/**
 * 시수 배정 생성/수정 (전공·체육 카드 연결 및 보통교과 인라인 입력 공용)
 */
export async function saveAssignmentAction(input: {
  id?: string;
  termId: string;
  curriculumItemId?: string | null;
  departmentName: string;
  classCode: string;
  teacherId: string;
  coTeachingGroupId?: string | null;
  subjectName: string;
  shortName: string;
  lessonType: string;
  weeklyHours: number;
  weeklySlots: number;
  roomId?: string | null;
  ncsUnits?: NcsUnit[];
  notes?: string;
}) {
  try {
    await requireStaff();
    const supabase = createAdminClient();

    const payload = {
      term_id: input.termId,
      curriculum_item_id: input.curriculumItemId || null,
      department_name: input.departmentName,
      class_code: input.classCode,
      teacher_id: input.teacherId,
      co_teaching_group_id: input.coTeachingGroupId || null,
      subject_name: input.subjectName.trim(),
      short_name: input.shortName.trim() || input.subjectName.trim().slice(0, 2),
      lesson_type: input.lessonType,
      weekly_hours: input.weeklyHours,
      weekly_slots: input.weeklySlots,
      room_id: input.roomId || null,
      ncs_units: input.ncsUnits || [],
      notes: input.notes?.trim() || '',
    };

    const { data, error } = input.id
      ? await supabase.from('tb_assignments').update(payload).eq('id', input.id).select().single()
      : await supabase.from('tb_assignments').insert(payload).select().single();

    if (error) throw error;
    revalidateBuilder(true);
    return { success: true, assignment: data };
  } catch (err: any) {
    return { success: false, error: err.message || '시수 배정 저장 실패' };
  }
}

/**
 * 코티칭 포함 복수 교사 일괄 시수 배정
 */
export async function saveCoTeachingAssignmentAction(input: {
  termId: string;
  curriculumItemId?: string | null;
  departmentName: string;
  classCode: string;
  teacherIds: string[];
  subjectName: string;
  shortName: string;
  lessonType: string;
  weeklyHours: number;
  weeklySlots: number;
  roomId?: string | null;
  ncsUnits?: NcsUnit[];
  notes?: string;
}) {
  try {
    await requireStaff();
    if (input.teacherIds.length === 0) {
      return { success: false, error: '최소 1명의 담당교사를 선택하세요.' };
    }
    const supabase = createAdminClient();
    const coTeachingGroupId = input.teacherIds.length > 1 ? crypto.randomUUID() : null;

    const payload = input.teacherIds.map((tid) => ({
      term_id: input.termId,
      curriculum_item_id: input.curriculumItemId || null,
      department_name: input.departmentName,
      class_code: input.classCode,
      teacher_id: tid,
      co_teaching_group_id: coTeachingGroupId,
      subject_name: input.subjectName.trim(),
      short_name: input.shortName.trim() || input.subjectName.trim().slice(0, 2),
      lesson_type: input.lessonType,
      weekly_hours: input.weeklyHours,
      weekly_slots: input.weeklySlots,
      room_id: input.roomId || null,
      ncs_units: input.ncsUnits || [],
      notes: input.notes?.trim() || '',
    }));

    const { data, error } = await supabase.from('tb_assignments').insert(payload).select();
    if (error) throw error;

    revalidateBuilder(true);
    return { success: true, assignments: data };
  } catch (err: any) {
    return { success: false, error: err.message || '코티칭 배정 저장 실패' };
  }
}

export async function deleteAssignmentAction(assignmentId: string) {
  try {
    await requireStaff();
    const supabase = createAdminClient();
    const { error } = await supabase.from('tb_assignments').delete().eq('id', assignmentId);
    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '배정 삭제 실패' };
  }
}

/**
 * 시간표 슬롯 배치 (서버 트랜잭션 레벨 충돌 재검증 & 동시 편집 방지)
 */
export async function placeSlotsAction(input: {
  termId: string;
  day: DayKey;
  periods: number[];
  assignmentIds: string[];
  roomId: string | null;
  electiveGroup?: string;
  isLocked?: boolean;
}) {
  try {
    const profile = await requireStaff();
    const isAdmin = profile.role === 'admin';
    const supabase = createAdminClient();

    // 1. 최신 컨텍스트 일괄 로드
    const [termRes, assignRes, slotsRes, teachersRes, deptsRes, roomsRes, currRes] =
      await Promise.all([
        supabase.from('tb_terms').select('*').eq('id', input.termId).single(),
        supabase.from('tb_assignments').select('*').in('id', input.assignmentIds),
        supabase.from('tb_slots').select('*').eq('term_id', input.termId),
        supabase.from('tb_teachers').select('*').eq('term_id', input.termId),
        supabase.from('tb_departments').select('*').eq('term_id', input.termId),
        supabase.from('tb_rooms').select('*').eq('term_id', input.termId),
        supabase.from('tb_curriculum_items').select('*').eq('term_id', input.termId),
      ]);

    if (termRes.error || !termRes.data) throw new Error('학기 정보를 찾을 수 없습니다.');
    const assignments = assignRes.data || [];
    if (assignments.length === 0) throw new Error('배정 정보를 찾을 수 없습니다.');

    const primary = assignments[0];

    // 2. 학과 제출 잠금 확인 (관리자 제외)
    const dept = (deptsRes.data || []).find((d) => d.name === primary.department_name);
    if (!isAdmin && dept && (dept.submission_status === 'submitted' || dept.submission_status === 'locked')) {
      return { success: false, error: `${dept.name}은(는) 제출 완료(잠금) 상태입니다. 수업계에 잠금 해제를 요청하세요.` };
    }

    // 3. 교육과정 연강 상한 조회
    const currItem = primary.curriculum_item_id
      ? (currRes.data || []).find((c) => c.id === primary.curriculum_item_id)
      : undefined;

    // 4. 서버 측 충돌 재검증 (Race Condition 방지)
    const conflicts = evaluatePlacementConflicts(
      {
        day: input.day,
        periods: input.periods,
        teacherIds: assignments.map((a) => a.teacher_id),
        classCode: primary.class_code,
        subjectName: primary.subject_name,
        lessonType: primary.lesson_type,
        roomId: input.roomId,
        coTeachingGroupId: primary.co_teaching_group_id,
        electiveGroup: input.electiveGroup || currItem?.elective_group || '',
        maxConsecutiveHours: currItem?.max_consecutive_hours ?? 4,
      },
      {
        slots: slotsRes.data || [],
        teachers: teachersRes.data || [],
        departments: deptsRes.data || [],
        rooms: roomsRes.data || [],
        fixedBlocks: termRes.data.fixed_blocks || [],
      }
    );

    const blockingErrors = conflicts.filter((c) => c.severity === 'error');
    if (blockingErrors.length > 0) {
      return {
        success: false,
        error: blockingErrors[0].message,
        conflicts,
      };
    }

    // 5. DB 삽입 (UNIQUE(term_id, day_of_week, period, teacher_id) 제약으로 동시성 보장)
    const rowsToInsert = [];
    for (const a of assignments) {
      for (const p of input.periods) {
        rowsToInsert.push({
          term_id: input.termId,
          day_of_week: input.day,
          period: p,
          assignment_id: a.id,
          teacher_id: a.teacher_id,
          department_name: a.department_name,
          class_code: a.class_code,
          subject_name: a.subject_name,
          short_name: a.short_name,
          lesson_type: a.lesson_type,
          room_id: input.roomId,
          co_teaching_group_id: a.co_teaching_group_id,
          elective_group: input.electiveGroup || currItem?.elective_group || '',
          is_locked: Boolean(input.isLocked),
          locked_by: input.isLocked ? profile.id : null,
          updated_by: profile.id,
        });
      }
    }

    const { data: inserted, error: insertErr } = await supabase
      .from('tb_slots')
      .insert(rowsToInsert)
      .select();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return {
          success: false,
          error: '방금 다른 사용자가 해당 교사의 시간을 먼저 선점했습니다. 화면을 새로고침하여 확인하세요.',
        };
      }
      throw insertErr;
    }

    revalidateBuilder();
    return {
      success: true,
      insertedSlots: inserted,
      warnings: conflicts.filter((c) => c.severity === 'warning'),
    };
  } catch (err: any) {
    return { success: false, error: err.message || '시간표 배치 실패' };
  }
}

/**
 * 슬롯 삭제 (단일 또는 코티칭 그룹/연강 블록 동시 삭제)
 */
export async function removeSlotsAction(slotIds: string[]) {
  try {
    const profile = await requireStaff();
    const isAdmin = profile.role === 'admin';
    const supabase = createAdminClient();

    const { data: targetSlots } = await supabase
      .from('tb_slots')
      .select('*')
      .in('id', slotIds);

    if (!targetSlots || targetSlots.length === 0) return { success: true };

    if (!isAdmin && targetSlots.some((s) => s.is_locked)) {
      return { success: false, error: '수업계가 고정 잠금 처리한 수업은 삭제할 수 없습니다.' };
    }

    const { error } = await supabase.from('tb_slots').delete().in('id', slotIds);
    if (error) throw error;

    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '슬롯 삭제 실패' };
  }
}

/**
 * 수업계 전용 슬롯 고정 잠금/해제
 */
export async function toggleSlotLockAction(slotIds: string[], isLocked: boolean) {
  try {
    const profile = await requireStaff();
    if (profile.role !== 'admin') {
      return { success: false, error: '수업계(관리자)만 수업을 고정 잠금할 수 있습니다.' };
    }
    const supabase = createAdminClient();
    const { error } = await supabase
      .from('tb_slots')
      .update({
        is_locked: isLocked,
        locked_by: isLocked ? profile.id : null,
        updated_by: profile.id,
        updated_at: new Date().toISOString(),
      })
      .in('id', slotIds);

    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '잠금 상태 변경 실패' };
  }
}

/**
 * 학과 작성 완료(제출) / 잠금 해제
 */
export async function updateDepartmentSubmissionAction(
  departmentId: string,
  status: SubmissionStatus
) {
  try {
    const profile = await requireStaff();
    if (status === 'draft' && profile.role !== 'admin') {
      return { success: false, error: '제출 잠금 해제는 수업계(관리자)만 가능합니다.' };
    }
    const supabase = createAdminClient();
    const { error } = await supabase
      .from('tb_departments')
      .update({ submission_status: status })
      .eq('id', departmentId);

    if (error) throw error;
    revalidateBuilder();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '상태 변경 실패' };
  }
}

/**
 * 연강 제한 예외(연장) 결재 사유서 작성 및 제출
 */
export async function saveExceptionDocAction(input: {
  termId: string;
  curriculumItemId: string | null;
  departmentName: string;
  teacherIds: string[];
  teacherNames: string;
  subjectName: string;
  targetClasses: string;
  weeklyHours: number;
  requestedConsecutiveHours: number;
  reasonTemplate: string;
  reasonDetail: string;
  safetyMeasures: string;
  ncsUnits: NcsUnit[];
}) {
  try {
    const profile = await requireStaff();
    const supabase = createAdminClient();

    const { data, error } = await supabase
      .from('tb_exception_docs')
      .insert({
        term_id: input.termId,
        curriculum_item_id: input.curriculumItemId,
        department_name: input.departmentName,
        teacher_ids: input.teacherIds,
        teacher_names: input.teacherNames,
        subject_name: input.subjectName,
        target_classes: input.targetClasses,
        weekly_hours: input.weeklyHours,
        requested_consecutive_hours: input.requestedConsecutiveHours,
        reason_template: input.reasonTemplate,
        reason_detail: input.reasonDetail,
        safety_measures: input.safetyMeasures,
        ncs_units: input.ncsUnits,
        status: 'submitted',
        created_by: profile.id,
      })
      .select()
      .single();

    if (error) throw error;
    revalidateBuilder(true);
    return { success: true, doc: data };
  } catch (err: any) {
    return { success: false, error: err.message || '사유서 저장 실패' };
  }
}

/**
 * 수업계(관리자) 전용: 연강 예외 사유서 1클릭 승인 -> 교육과정 상한 즉시 해제
 */
export async function approveExceptionDocAction(docId: string) {
  try {
    const profile = await requireStaff();
    if (profile.role !== 'admin') {
      return { success: false, error: '수업계(관리자)만 연강 제한을 해제할 수 있습니다.' };
    }
    const supabase = createAdminClient();

    const { data: doc, error: fetchErr } = await supabase
      .from('tb_exception_docs')
      .select('*')
      .eq('id', docId)
      .single();

    if (fetchErr || !doc) throw new Error('사유서를 찾을 수 없습니다.');

    await supabase
      .from('tb_exception_docs')
      .update({
        status: 'approved',
        approved_by: profile.id,
        approved_at: new Date().toISOString(),
      })
      .eq('id', docId);

    if (doc.curriculum_item_id) {
      await supabase
        .from('tb_curriculum_items')
        .update({
          max_consecutive_hours: doc.requested_consecutive_hours,
          consecutive_override_reason: `[수업계 승인] ${doc.reason_template}`,
        })
        .eq('id', doc.curriculum_item_id);
    }

    revalidateBuilder(true);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || '승인 처리 실패' };
  }
}
