'use server';

import { revalidatePath } from 'next/cache';
import ExcelJS from 'exceljs';
import { createAdminClient } from '@/lib/supabase/server';
import { checkTeachingSupportPermission } from '@/lib/permissions';
import { getCurrentUserProfile } from '@/lib/data';
import { logAuditAction } from '@/lib/audit-logger';
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions';
import { getSubstitutePageData } from '@/app/(dashboard)/teaching-support/substitute/actions';
import { getDayOfWeekFromDate } from '@/lib/substitute/validator';
import {
  DailyProctorSharePayload,
  ExamProctorPlan,
} from '@/lib/exam-proctor/types';
import {
  computeTeacherProctorStats,
  getAllAuthorsAtSlot,
  getEffectiveProctorPool,
  getRoomLayoutsForDate,
  getSlotSubjectSetting,
  getTargetRooms,
} from '@/lib/exam-proctor/scheduler';
import type { ParsedTimetableResult } from '@/lib/timetable/parser';

const PAGE_PATH = '/teaching-support/exam-proctor';
const SHARE_PATH = '/share/exam-proctor';

function getPlansKey(year: number) {
  return `exam_proctor_plans_${year}`;
}

function getTodayKST(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

export async function getExamProctorPageData() {
  const allowed = await checkTeachingSupportPermission(PAGE_PATH);
  if (!allowed) {
    throw new Error('시험감독 시간표 메뉴 접근 권한이 없습니다.');
  }

  const [settings, profile] = await Promise.all([
    getSystemSettings(),
    getCurrentUserProfile(),
  ]);

  const academicYear = settings.baseYear || new Date().getFullYear();
  const subData = await getSubstitutePageData(academicYear);

  const supabase = createAdminClient();
  const [plansRes, profilesRes] = await Promise.all([
    supabase
      .from('system_settings')
      .select('value')
      .eq('key', getPlansKey(academicYear))
      .maybeSingle(),
    supabase
      .from('profiles')
      .select('full_name, role')
      .in('role', ['teacher', 'admin'])
      .order('full_name', { ascending: true }),
  ]);

  const storedPlans: ExamProctorPlan[] = Array.isArray(plansRes.data?.value)
    ? (plansRes.data.value as ExamProctorPlan[])
    : [];

  const staffNames = Array.from(
    new Set(
      (profilesRes.data || [])
        .map((p: any) => (p.full_name || '').trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, 'ko-KR'));

  return {
    academicYear,
    isAdmin: profile?.role === 'admin',
    currentUserName: profile?.full_name || profile?.username || '',
    timetableData: subData.timetableData,
    calendarConfig: subData.initialCalendarConfig,
    applications: subData.initialApplications || [],
    storedPlans,
    staffNames,
  };
}

export async function saveExamProctorPlanAction(
  plan: ExamProctorPlan,
  options?: { forceOverwrite?: boolean }
): Promise<{ success: boolean; data?: ExamProctorPlan[]; conflict?: boolean; error?: string }> {
  const allowed = await checkTeachingSupportPermission(PAGE_PATH);
  if (!allowed) {
    return { success: false, error: '저장 권한이 없습니다.' };
  }

  try {
    const profile = await getCurrentUserProfile();
    const supabase = createAdminClient();
    const key = getPlansKey(plan.academicYear);

    const { data: existingRow } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    const currentList: ExamProctorPlan[] = Array.isArray(existingRow?.value)
      ? (existingRow.value as ExamProctorPlan[])
      : [];

    const existingPlan = currentList.find((p) => p.examId === plan.examId);
    if (
      !options?.forceOverwrite &&
      existingPlan?.updatedAt &&
      existingPlan.updatedAt !== plan.updatedAt
    ) {
      const byText = existingPlan.updatedBy ? ` (${existingPlan.updatedBy})` : '';
      return {
        success: false,
        conflict: true,
        error: `다른 사용자가 먼저 시험감독표를 수정하여 저장했습니다${byText}. 새로고침 후 다시 확인하거나 덮어쓰기를 선택해 주세요.`,
      };
    }

    const now = new Date().toISOString();
    const updatedPlan: ExamProctorPlan = {
      ...plan,
      updatedAt: now,
      updatedBy: profile?.full_name || profile?.username || '',
    };

    const nextList = [
      ...currentList.filter((p) => p.examId !== updatedPlan.examId),
      updatedPlan,
    ].sort((a, b) => (a.config.startDate || '').localeCompare(b.config.startDate || ''));

    const { error } = await supabase.from('system_settings').upsert(
      {
        key,
        value: nextList,
        updated_at: now,
      },
      { onConflict: 'key' }
    );

    if (error) {
      return { success: false, error: error.message };
    }

    try {
      await logAuditAction({
        actor_name: profile?.full_name || profile?.username || '교직원',
        action_type: 'SYSTEM_SETTING_UPDATE',
        target_name: `[시험감독 시간표] ${updatedPlan.config.examName} 저장`,
        details: {
          academicYear: updatedPlan.academicYear,
          examId: updatedPlan.examId,
          examName: updatedPlan.config.examName,
          roomCount: updatedPlan.roomAssignments.length,
          hallCount: updatedPlan.hallAssignments.length,
          isPublishedToShare: Boolean(updatedPlan.isPublishedToShare),
        },
      });
    } catch (auditErr) {
      console.error('Failed to log audit for saveExamProctorPlanAction:', auditErr);
    }

    revalidatePath(PAGE_PATH);
    revalidatePath(SHARE_PATH);
    return { success: true, data: nextList };
  } catch (err: any) {
    return { success: false, error: err?.message || '저장 중 오류가 발생했습니다.' };
  }
}

export async function deleteExamProctorPlanAction(
  academicYear: number,
  examId: string
): Promise<{ success: boolean; data?: ExamProctorPlan[]; error?: string }> {
  const allowed = await checkTeachingSupportPermission(PAGE_PATH);
  if (!allowed) {
    return { success: false, error: '삭제 권한이 없습니다.' };
  }

  try {
    const supabase = createAdminClient();
    const key = getPlansKey(academicYear);
    const { data: existingRow } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();

    const currentList: ExamProctorPlan[] = Array.isArray(existingRow?.value)
      ? (existingRow.value as ExamProctorPlan[])
      : [];

    const nextList = currentList.filter((p) => p.examId !== examId);
    const now = new Date().toISOString();

    const { error } = await supabase.from('system_settings').upsert(
      {
        key,
        value: nextList,
        updated_at: now,
      },
      { onConflict: 'key' }
    );

    if (error) {
      return { success: false, error: error.message };
    }

    try {
      const profile = await getCurrentUserProfile();
      const deletedTarget = currentList.find((p) => p.examId === examId);
      await logAuditAction({
        actor_name: profile?.full_name || profile?.username || '교직원',
        action_type: 'SYSTEM_SETTING_UPDATE',
        target_name: `[시험감독 시간표] ${deletedTarget?.config.examName || examId} 삭제`,
        details: { academicYear, examId },
      });
    } catch (auditErr) {
      console.error('Failed to log audit for deleteExamProctorPlanAction:', auditErr);
    }

    revalidatePath(PAGE_PATH);
    revalidatePath(SHARE_PATH);
    return { success: true, data: nextList };
  } catch (err: any) {
    return { success: false, error: err?.message || '삭제 중 오류가 발생했습니다.' };
  }
}

/**
 * 외부 공유 페이지(/share/exam-proctor) 전용 서버 조회
 * - 한국시간(KST) 오늘 날짜에 해당하는 시험 일정만 필터링하여 반환 (미래/과거 일자 비노출)
 */
export async function getSharedTodayProctorData(): Promise<DailyProctorSharePayload> {
  const today = getTodayKST();
  const dayOfWeek = getDayOfWeekFromDate(today) || '';

  try {
    const settings = await getSystemSettings();
    const academicYear = settings.baseYear || new Date().getFullYear();
    const supabase = createAdminClient();

    const { data } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', getPlansKey(academicYear))
      .maybeSingle();

    const plans: ExamProctorPlan[] = Array.isArray(data?.value)
      ? (data.value as ExamProctorPlan[])
      : [];

    const matchedPlan = plans.find(
      (p) =>
        p.isPublishedToShare &&
        p.config.daySchedules.some((d) => d.date === today)
    );

    if (!matchedPlan) {
      return {
        date: today,
        dayOfWeek,
        examName: null,
        isPublished: false,
        floors: [],
        roomLayouts: [],
        roomAssignments: [],
        hallAssignments: [],
        authorWaitingByPeriod: {},
      };
    }

    const daySchedule = matchedPlan.config.daySchedules.find((d) => d.date === today);
    const roomAssignments = matchedPlan.roomAssignments.filter((r) => r.date === today);
    const hallAssignments = matchedPlan.hallAssignments.filter((h) => h.date === today);
    const floorsForToday =
      matchedPlan.config.dailyFloorLayouts?.[today] ||
      matchedPlan.config.floors ||
      [];
    const roomLayouts =
      matchedPlan.config.dailyRoomLayouts?.[today] ||
      matchedPlan.config.roomLayouts ||
      [];

    const authorWaitingByPeriod: Record<
      number,
      { grade: number; deptName?: string; subjectName: string; teachers: string[] }[]
    > = {};

    (daySchedule?.activePeriods || []).forEach((period) => {
      const teachers = getAllAuthorsAtSlot(today, period, matchedPlan.config);
      if (teachers.length > 0) {
        authorWaitingByPeriod[period] = [
          {
            grade: 0,
            subjectName: '시험 출제 대기',
            teachers,
          },
        ];
      }
    });

    return {
      date: today,
      dayOfWeek,
      examName: matchedPlan.config.examName,
      isPublished: true,
      daySchedule,
      leftDirectionLabel: matchedPlan.config.leftDirectionLabel,
      rightDirectionLabel: matchedPlan.config.rightDirectionLabel,
      floors: floorsForToday,
      roomLayouts,
      roomAssignments,
      hallAssignments,
      authorWaitingByPeriod,
    };
  } catch (err) {
    console.error('getSharedTodayProctorData error:', err);
    return {
      date: today,
      dayOfWeek,
      examName: null,
      isPublished: false,
      floors: [],
      roomLayouts: [],
      roomAssignments: [],
      hallAssignments: [],
      authorWaitingByPeriod: {},
    };
  }
}

export async function exportExamProctorExcelAction(
  plan: ExamProctorPlan,
  timetableData: ParsedTimetableResult
): Promise<{ success: boolean; data?: string; fileName?: string; error?: string }> {
  try {
    const wb = new ExcelJS.Workbook();
    const rooms = getTargetRooms(timetableData, plan.config);
    const floors = (plan.config.floors || []).filter((f) => f.proctorCount > 0);

    // 1. 고사실·복도 배정표 시트
    const ws = wb.addWorksheet('시험감독 배정표', {
      pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    const headers = [
      '일자',
      '교시',
      '시간',
      '출제 대기',
      ...floors.map((f) => `${f.floorName} 복도`),
      ...rooms.map((r) => r.classCode),
    ];

    ws.mergeCells(1, 1, 1, headers.length);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = `${plan.config.examName} 시험감독 배정표`;
    titleCell.font = { name: '맑은 고딕', size: 15, bold: true };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 28;

    const headerRow = ws.getRow(2);
    headerRow.values = headers;
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = {
        top: { style: 'thin' },
        bottom: { style: 'thin' },
        left: { style: 'thin' },
        right: { style: 'thin' },
      };
    });

    let rowIdx = 3;
    const sortedDays = [...plan.config.daySchedules].sort((a, b) => a.date.localeCompare(b.date));
    sortedDays.forEach((day) => {
      const dow = getDayOfWeekFromDate(day.date);
      [...day.activePeriods].sort((a, b) => a - b).forEach((period) => {
        const authors = getAllAuthorsAtSlot(day.date, period, plan.config);

        const floorVals = floors.map((f) => {
          const found = plan.hallAssignments.find(
            (h) => h.date === day.date && h.period === period && h.floorId === f.id
          );
          return found?.proctors.join(', ') || '-';
        });

        const roomVals = rooms.map((r) => {
          const found = plan.roomAssignments.find(
            (a) => a.date === day.date && a.period === period && a.classCode === r.classCode
          );
          if (!found || found.mode === 'none') return '미응시';
          const tag = found.mode === 'self_study' ? '[자습] ' : '';
          if (found.subProctor) {
            return `${tag}${found.mainProctor || '-'} / ${found.subProctor}`;
          }
          return `${tag}${found.mainProctor || '-'}`;
        });

        const row = ws.getRow(rowIdx++);
        row.values = [
          `${day.date}(${dow})`,
          `${period}교시`,
          day.periodTimes?.[period] || '',
          authors.join(', ') || '-',
          ...floorVals,
          ...roomVals,
        ];
        row.height = 22;
        row.eachCell((cell) => {
          cell.font = { name: '맑은 고딕', size: 9.5 };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
            right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          };
        });
      });
    });

    headers.forEach((_, i) => {
      ws.getColumn(i + 1).width = i === 0 ? 15 : i === 3 ? 16 : 13;
    });

    // 2. 교사별 감독 통계 시트
    const wsStats = wb.addWorksheet('교사별 감독 통계');
    const pool = getEffectiveProctorPool(timetableData, plan.config);
    const statsMap = computeTeacherProctorStats(
      pool,
      plan.config,
      plan.roomAssignments,
      plan.hallAssignments
    );

    wsStats.getRow(1).values = ['교사명', '총 감독 횟수', '정감독', '부감독', '복도감독', '출제 대기'];
    wsStats.getRow(1).font = { name: '맑은 고딕', size: 10, bold: true };

    let sIdx = 2;
    Object.values(statsMap)
      .sort((a, b) => b.totalCount - a.totalCount || a.teacherName.localeCompare(b.teacherName, 'ko-KR'))
      .forEach((st) => {
        wsStats.getRow(sIdx++).values = [
          st.teacherName,
          st.totalCount,
          st.mainCount,
          st.subCount,
          st.hallCount,
          st.authorCount,
        ];
      });

    const buffer = await wb.xlsx.writeBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    return {
      success: true,
      data: base64,
      fileName: `${plan.config.examName}_시험감독배정표.xlsx`,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || '엑셀 생성 실패' };
  }
}
