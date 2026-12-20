'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getCurrentUserProfile } from '@/lib/data'
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions'

const UNIVERSITY_STATUS_SETTING_KEY = 'class_management_university_status_enabled'

/**
 * 학반 관리 3학년 진학현황(대학교, 학과, 전공일치) 노출 여부 조회 (기본값: true)
 */
export async function getClassManagementUniversityStatusEnabled(): Promise<boolean> {
  try {
    const supabase = createAdminClient()
    const { data } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', UNIVERSITY_STATUS_SETTING_KEY)
      .maybeSingle()

    if (typeof data?.value === 'boolean') {
      return data.value
    }
    return true
  } catch {
    return true
  }
}

/**
 * 학반 관리 3학년 진학현황 노출 ON/OFF 설정 (관리자 전용)
 */
export async function setClassManagementUniversityStatusEnabled(
  enabled: boolean
): Promise<{ success: boolean; enabled?: boolean; error?: string }> {
  try {
    const profile = await getCurrentUserProfile()
    if (!profile || profile.role !== 'admin') {
      return { success: false, error: '관리자만 설정을 변경할 수 있습니다.' }
    }

    const supabase = createAdminClient()
    const now = new Date().toISOString()
    const { error } = await supabase.from('system_settings').upsert(
      {
        key: UNIVERSITY_STATUS_SETTING_KEY,
        value: enabled,
        updated_at: now,
      },
      { onConflict: 'key' }
    )

    if (error) {
      return { success: false, error: error.message }
    }

    try {
      const { logAuditAction } = await import('@/lib/audit-logger')
      await logAuditAction({
        actor_name: profile.full_name || profile.username || '관리자',
        action_type: 'SYSTEM_SETTING_UPDATE',
        target_name: `[학반 관리] 3학년 진학현황 ${enabled ? 'ON' : 'OFF'}`,
        details: { key: UNIVERSITY_STATUS_SETTING_KEY, enabled },
      })
    } catch (e) {
      console.error('Audit log error (university status toggle):', e)
    }

    revalidatePath('/class-management')
    return { success: true, enabled }
  } catch (err: any) {
    return { success: false, error: err?.message || '설정 저장 중 오류가 발생했습니다.' }
  }
}

/**
 * 학적 이력 동기화 (내부 함수 - 학사학년도 공식 적용)
 */
async function syncAcademicHistory(studentUuid: string, info: any) {
  const supabase = await createClient()
  const settings = await getSystemSettings()
  
  // 학년 계산 공식: Grade = 4 - (GraduationYear - AcademicYear)
  const gradYear = info.graduation_year
  const diff = gradYear - settings.baseYear;
  const grade = diff === 1 ? 3 : 
                diff === 2 ? 2 : 
                diff === 3 ? 1 : null;

  if (!grade) return

  let teacherName = null;
  if (info.major && info.class_info) {
    const cleanMajor = info.major.replace(/과|공업계/g, '').trim();
    const cleanClass = info.class_info.replace(/반|학년/g, '').trim();
    
    const { data: teachers } = await supabase
      .from('profiles')
      .select('username, assigned_grade, assigned_major, assigned_class')
      .not('assigned_major', 'is', null);
      
    if (teachers) {
      const matchedTeacher = teachers.find((t: any) => {
        const tMajor = (t.assigned_major || '').replace(/과|공업계/g, '').trim();
        const tClass = (t.assigned_class || '').replace(/반|학년/g, '').trim();
        const tGrade = t.assigned_grade;
        return tMajor === cleanMajor && tClass === cleanClass && (tGrade ? tGrade === grade : true);
      });
      if (matchedTeacher) teacherName = matchedTeacher.username;
    }
  }

  await supabase
    .from('student_academic_history')
    .upsert({
      student_id: studentUuid,
      grade,
      academic_year: settings.baseYear,
      major: info.major,
      class_info: info.class_info,
      student_number: info.student_number,
      teacher_name: teacherName
    }, { onConflict: 'student_id, academic_year' })
}

const ALLOWED_PERSONAL_FIELDS = [
  'phone_number',
  'career_aspiration',
  'special_notes',
  'career_course',
  'university_name',
  'university_department',
  'university_major_match',
  'certificates',
  'military_status',
  'desired_work_area',
  'parents_opinion',
  'shoe_size',
  'top_size',
  'personal_remarks',
] as const

/**
 * 학생 인적사항 개별 수정 (students 테이블 대상)
 */
export async function updatePersonalDetail(id: string, field: string, value: any) {
  const profile = await getCurrentUserProfile()
  if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) {
    return { success: false, error: '수정 권한이 없습니다.' }
  }

  if (!ALLOWED_PERSONAL_FIELDS.includes(field as any)) {
    return { success: false, error: '허용되지 않은 수정 항목입니다.' }
  }

  const supabase = createAdminClient()

  const { error } = await supabase
    .from('students')
    .update({ [field]: (value === '' || value === 'CLEARED') ? null : value, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (error) return { success: false, error: error.message }

  // 감사 로그 비동기 기록
  void (async () => {
    try {
      const { logAuditAction } = await import('@/lib/audit-logger');
      const { data: st } = await supabase.from('students').select('student_name').eq('id', id).single();
      await logAuditAction({
        action_type: 'STUDENT_UPDATE',
        target_name: `${st?.student_name || '학생'} - [${field}]`,
        details: { student_id: id, field, new_value: value }
      });
    } catch (e) {}
  })();

  const { clearAssignedStudentDetailsCache } = await import('@/lib/data');
  await clearAssignedStudentDetailsCache();

  revalidateTag('students')
  revalidateTag('middle-school-employment')
  revalidateTag('counseling-logs')
  revalidateTag('students')
  revalidatePath('/class-management')
  revalidatePath('/employment-status')
  revalidatePath('/students')
  revalidatePath('/admin/students')
  revalidatePath('/admission/middle-school-employment')
  revalidatePath('/share/admission/middle-school-employment')
  revalidatePath('/dashboard')
  return { success: true }
}

/**
 * 학생 인적사항 일괄 수정 (students 테이블 대상)
 */
export async function bulkUpdatePersonalDetails(updates: { id: string, field: string, value: any }[]) {
  if (!updates || updates.length === 0) return { success: true };

  const invalidField = updates.find(u => !ALLOWED_PERSONAL_FIELDS.includes(u.field as any))
  if (invalidField) {
    return { success: false, error: `허용되지 않은 수정 항목입니다: ${invalidField.field}` }
  }

  const supabase = createAdminClient()
  const studentsMap = new Map<string, Record<string, any>>();

  for (const update of updates) {
    let record = studentsMap.get(update.id);
    if (!record) {
      record = { id: update.id, updated_at: new Date().toISOString() };
      studentsMap.set(update.id, record);
    }
    record[update.field] = (update.value === '' || update.value === 'CLEARED') ? null : update.value;
  }

  const updatePromises = Array.from(studentsMap.entries()).map(([id, record]) => {
    const { id: _, ...fields } = record;
    return supabase.from('students').update(fields).eq('id', id);
  });

  const results = await Promise.all(updatePromises);
  const errorResult = results.find(r => r.error);
  if (errorResult?.error) {
    return { success: false, error: errorResult.error.message };
  }

  const { clearAssignedStudentDetailsCache } = await import('@/lib/data');
  await clearAssignedStudentDetailsCache();

  revalidateTag('students')
  revalidateTag('middle-school-employment')
  revalidateTag('counseling-logs')
  revalidateTag('students')
  revalidatePath('/class-management')
  revalidatePath('/employment-status')
  revalidatePath('/students')
  revalidatePath('/admin/students')
  revalidatePath('/admission/middle-school-employment')
  revalidatePath('/share/admission/middle-school-employment')
  revalidatePath('/dashboard')
  return { success: true }
}

/**
 * 학생 진급 처리 (students 테이블의 소속 정보 업데이트)
 */
export async function promoteStudents(updates: { 
  id: string, 
  next_major: string,
  next_class: string,
  next_number: string,
  student_name: string
}[]) {
  const supabase = await createClient()

  // 현재 학생들의 졸업연도 정보를 가져옵니다.
  const { data: students } = await supabase
    .from('students')
    .select('id, graduation_year')
    .in('id', updates.map(u => u.id))

  const updatePromises = updates.map(async (u) => {
    const student = students?.find(s => s.id === u.id)
    if (!student) return { error: 'Student not found' }

    // 1. 인적사항 업데이트
    const { error: updateError } = await supabase
      .from('students')
      .update({ 
        major: u.next_major,
        class_info: u.next_class,
        student_number: u.next_number
      })
      .eq('id', u.id)

    if (updateError) throw updateError;

    // 2. 신규 소속에 따른 학적 이력 기록
    await syncAcademicHistory(u.id, {
      major: u.next_major,
      class_info: u.next_class,
      student_number: u.next_number,
      graduation_year: student.graduation_year
    })

    return { success: true }
  })

  try {
    await Promise.all(updatePromises)
  } catch (error: any) {
    return { error: error.message }
  }

  const { clearAssignedStudentDetailsCache } = await import('@/lib/data');
  await clearAssignedStudentDetailsCache();

  revalidateTag('students');
  revalidateTag('middle-school-employment');
  revalidatePath('/class-management');
  revalidatePath('/employment-status');
  revalidatePath('/students');
  revalidatePath('/admin/students');
  revalidatePath('/admission/middle-school-employment');
  revalidatePath('/share/admission/middle-school-employment');
  revalidatePath('/dashboard');
  
  return { success: true }
}

/**
 * 상담 내역 조회 (UUID 기준)
 */
export async function getCounselingLogs(studentId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('student_counseling_logs')
    .select('*')
    .eq('student_id', studentId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Counseling logs fetch error:', error.message);
    return { data: [], error: error.message }
  }

  return { data: data || [], error: null }
}

/**
 * 학적 이력 및 담임교사 정보 동적 조회 (DB 기반)
 */
export async function getAcademicHistory(studentId: string) {
  const supabase = await createClient()

  const [historyRes, studentRes, settingsRes, teachersRes] = await Promise.all([
    supabase
      .from('student_academic_history')
      .select('*')
      .eq('student_id', studentId)
      .order('academic_year', { ascending: false }),
    supabase
      .from('students')
      .select('id, graduation_year, major, class_info, student_number')
      .eq('id', studentId)
      .single(),
    supabase.from('system_settings').select('value').eq('key', 'base_year').maybeSingle(),
    supabase
      .from('profiles')
      .select('username, assigned_grade, assigned_major, assigned_class')
      .not('assigned_major', 'is', null)
  ]);

  const history = historyRes.data || [];
  const student = studentRes.data;
  const teachers = teachersRes.data || [];
  
  const baseYear: number = (settingsRes.data?.value as any)?.year ?? 2026;

  // 만약 현재 학년 데이터가 history에 없다면 student 정보로 현재 학년 히스토리 항목 구성
  if (student && student.graduation_year && student.major && student.class_info) {
    const currentGrade = 4 - (student.graduation_year - baseYear);
    if (currentGrade >= 1 && currentGrade <= 3) {
      const hasCurrent = history.some(h => h.grade === currentGrade);
      if (!hasCurrent) {
        const cleanMajor = (student.major || '').replace(/과|공업계/g, '').trim();
        const cleanClass = (student.class_info || '').replace(/반|학년/g, '').trim();
        const matchedTeacher = teachers.find(t => {
          const tMajor = (t.assigned_major || '').replace(/과|공업계/g, '').trim();
          const tClass = (t.assigned_class || '').replace(/반|학년/g, '').trim();
          const tGrade = t.assigned_grade;
          return tMajor === cleanMajor && tClass === cleanClass && (tGrade ? tGrade === currentGrade : true);
        });

        history.push({
          id: `current-${student.id}`,
          student_id: student.id,
          academic_year: baseYear,
          grade: currentGrade,
          major: student.major,
          class_info: student.class_info,
          student_number: student.student_number,
          teacher_name: matchedTeacher ? matchedTeacher.username : null
        });
      }
    }
  }

  // DB profiles 테이블과 연동하여 teacher_name이 미기재된 항목의 담임교사 성명 보완
  const enrichedHistory = history.map(h => {
    let teacherName = h.teacher_name;
    if (!teacherName && h.major && h.class_info) {
      const cleanMajor = (h.major || '').replace(/과|공업계/g, '').trim();
      const cleanClass = (h.class_info || '').replace(/반|학년/g, '').trim();
      const grade = h.grade;

      const matchedTeacher = teachers.find(t => {
        const tMajor = (t.assigned_major || '').replace(/과|공업계/g, '').trim();
        const tClass = (t.assigned_class || '').replace(/반|학년/g, '').trim();
        const tGrade = t.assigned_grade;
        return tMajor === cleanMajor && tClass === cleanClass && (tGrade ? tGrade === grade : true);
      });

      if (matchedTeacher) {
        teacherName = matchedTeacher.username;
      }
    }
    return {
      ...h,
      teacher_name: teacherName || null
    };
  });

  return { data: enrichedHistory, error: null };
}


/**
 * 상담 일지 저장 (UUID 기준)
 */
export async function addCounselingLog(studentId: string, content: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: '인증되지 않은 사용자입니다.' }

  const { data: profile } = await supabase.from('profiles').select('username').eq('id', user.id).single()

  const { error } = await supabase
    .from('student_counseling_logs')
    .insert({
      student_id: studentId,
      content,
      author_id: user.id,
      author_name: profile?.username || '알 수 없는 교사'
    })

  if (error) return { error: error.message }

  revalidateTag('counseling-logs')
  revalidateTag('students')
  revalidatePath('/class-management')
  revalidatePath('/employment-status')
  revalidatePath('/students')
  revalidatePath('/admin/students')
  revalidatePath('/dashboard')
  return { success: true }
}

/**
 * 상담 일지 수정
 */
export async function updateCounselingLog(logId: string, content: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: '인증되지 않은 사용자입니다.' }

  const { data: log } = await supabase.from('student_counseling_logs').select('author_id').eq('id', logId).single()
  if (log?.author_id !== user.id) return { error: '본인이 작성한 상담 일지만 수정할 수 있습니다.' }

  const { error } = await supabase
    .from('student_counseling_logs')
    .update({ content, updated_at: new Date().toISOString() })
    .eq('id', logId)

  if (error) return { error: error.message }

  revalidateTag('counseling-logs')
  revalidateTag('students')
  revalidatePath('/class-management')
  revalidatePath('/employment-status')
  revalidatePath('/students')
  revalidatePath('/admin/students')
  revalidatePath('/dashboard')
  return { success: true }
}

/**
 * 상담 일지 삭제
 */
export async function deleteCounselingLog(logId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: '인증되지 않은 사용자입니다.' }

  const { data: log } = await supabase.from('student_counseling_logs').select('author_id').eq('id', logId).single()
  if (log?.author_id !== user.id) return { error: '본인이 작성한 상담 일지만 삭제할 수 있습니다.' }

  const { error } = await supabase
    .from('student_counseling_logs')
    .delete()
    .eq('id', logId)

  if (error) return { error: error.message }

  revalidateTag('counseling-logs')
  revalidateTag('students')
  revalidatePath('/class-management')
  revalidatePath('/employment-status')
  revalidatePath('/students')
  revalidatePath('/admin/students')
  revalidatePath('/dashboard')
  return { success: true }
}
