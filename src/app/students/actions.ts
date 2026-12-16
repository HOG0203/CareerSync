'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions'
import { authorizeStudentUpdates } from '@/lib/student-access'
import { saveInOrder } from '@/lib/bulk-save'
import { STUDENT_FIELDS as BASIC_INFO_FIELDS, TRAINING_FIELDS as FIELD_TRAINING_EDITABLE_FIELDS } from '@/lib/access-policy'

import { normalizeDate, updateStudentFieldTrainingRecord } from '@/lib/student-training'
import {
  EmploymentHistoryItem as NormalizedEmploymentHistoryItem,
  fetchStudentEmploymentHistories,
  replaceStudentEmploymentHistories,
  syncSingleEmploymentFieldToHistory,
} from '@/lib/employment-history'

/**
 * 학적 이력 동기화
 */
async function syncAcademicHistory(supabase: any, studentUuid: string, info: any, targetAcademicYear?: number) {
  const settings = targetAcademicYear ? { baseYear: targetAcademicYear } : await getSystemSettings()
  const gradYear = info.graduation_year
  if (!gradYear) return

  const diff = gradYear - settings.baseYear;
  const grade = diff === 1 ? 3 : 
                diff === 2 ? 2 : 
                diff === 3 ? 1 : null;

  if (!grade) return;

  let teacherName = null;
  if (info.major && info.class_info) {
    const cleanMajor = info.major.replace(/과|공업계/g, '').trim();
    const cleanClass = info.class_info.replace(/반|학년/g, '').trim();
    
    const { data: teachers } = await supabase
      .from('profiles')
      .select('username, assigned_major, assigned_class, assigned_grade')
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

  const { error: historyError } = await supabase
    .from('student_academic_history')
    .upsert({
      student_id: studentUuid,
      grade,
      academic_year: settings.baseYear,
      major: info.major,
      class_info: info.class_info,
      student_number: info.student_number,
      teacher_name: teacherName
    }, { onConflict: 'student_id, academic_year' });
  if (historyError) {
    console.error(`학적 이력 동기화 실패:`, historyError);
    throw new Error(`학적 이력 동기화 실패: ${historyError.message}`);
  }
}

function buildAcademicHistoryRecord(studentUuid: string, info: any, baseYear: number, teachers: any[]) {
  const gradYear = info.graduation_year
  if (!gradYear) return null

  const diff = gradYear - baseYear;
  const grade = diff === 1 ? 3 : 
                diff === 2 ? 2 : 
                diff === 3 ? 1 : null;

  if (!grade) return null;

  let teacherName = null;
  if (info.major && info.class_info) {
    const cleanMajor = info.major.replace(/과|공업계/g, '').trim();
    const cleanClass = info.class_info.replace(/반|학년/g, '').trim();
    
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

  return {
    student_id: studentUuid,
    grade,
    academic_year: baseYear,
    major: info.major,
    class_info: info.class_info,
    student_number: info.student_number,
    teacher_name: teacherName
  };
}

import { parseCSVText } from '@/lib/student-utils';


export async function bulkPromoteFromExcel(
  csvData: string,
  options?: { targetAcademicYear?: number; sourceGraduationYear?: number }
) {
  if ((await getCurrentUserProfile())?.role !== 'admin') return { success: false, count: 0, error: '관리자 권한이 필요합니다.' };
  const supabase = await createClient()
  const parsedRows = parseCSVText(csvData);
  if (parsedRows.length <= 1) return { success: false, count: 0, errors: ['데이터 행이 없습니다.'] };
  
  const dataRows = parsedRows.slice(1);

  // 1. 기준 설정, 전체 학생, 담임 교사 목록을 병렬로 1회 일괄 조회 (N+1 제거)
  const [settings, studentsRes, teachersRes] = await Promise.all([
    getSystemSettings(),
    supabase.from('students').select('id, student_id, graduation_year, major, class_info, student_number'),
    supabase
      .from('profiles')
      .select('username, assigned_major, assigned_class, assigned_grade')
      .not('assigned_major', 'is', null),
  ]);

  if (studentsRes.error) {
    return { success: false, count: 0, error: `학생 목록 조회 실패: ${studentsRes.error.message}` };
  }

  const targetAcademicYear = options?.targetAcademicYear || settings.baseYear;
  const sourceGraduationYear = options?.sourceGraduationYear;
  const isFuturePrePromotion = targetAcademicYear > settings.baseYear;

  const byStudentId = new Map<string, any>();
  const byPrevKey = new Map<string, any>();
  (studentsRes.data || []).forEach((s: any) => {
    if (sourceGraduationYear && s.graduation_year !== sourceGraduationYear) return;
    if (s.student_id) byStudentId.set(String(s.student_id).trim(), s);
    if (s.major && s.class_info && s.student_number !== null && s.student_number !== undefined) {
      byPrevKey.set(`${String(s.major).trim()}|${String(s.class_info).trim()}|${String(s.student_number).trim()}`, s);
    }
  });

  const teachers = teachersRes.data || [];
  const nowIso = new Date().toISOString();
  const pendingUpdates: {
    id: string;
    studentName: string;
    payload: Record<string, any> | null;
    prevHistory: any;
    nextHistory: any;
  }[] = [];
  const errors: string[] = [];

  for (const values of dataRows) {
    let student_id: string | null = null;
    let student_name: string | null = null;
    let prev_major: string | null = null;
    let prev_class: string | null = null;
    let prev_number: string | null = null;
    let next_major: string | null = null;
    let next_class: string | null = null;
    let next_number: string | null = null;
    let middle_school: string | null = null;

    if (values.length >= 9) {
      // 9컬럼 서식: [0]학번, [1]성명, [2]기존학과, [3]기존반, [4]기존번호, [5]신규학과, [6]신규반, [7]신규번호, [8]출신중학교
      student_id = values[0];
      student_name = values[1];
      prev_major = values[2];
      prev_class = values[3];
      prev_number = values[4];
      next_major = values[5];
      next_class = values[6];
      next_number = values[7];
      middle_school = values[8]?.trim() || null;
    } else if (values.length === 8) {
      if (values[0] && values[0].length > 10) {
        student_id = values[0];
        student_name = values[1];
        prev_major = values[2];
        prev_class = values[3];
        prev_number = values[4];
        next_major = values[5];
        next_class = values[6];
        next_number = values[7];
      } else {
        student_name = values[0];
        prev_major = values[1];
        prev_class = values[2];
        prev_number = values[3];
        next_major = values[4];
        next_class = values[5];
        next_number = values[6];
        middle_school = values[7]?.trim() || null;
      }
    } else {
      // 7컬럼 최신 서식: [0]성명, [1]기존학과, [2]기존반, [3]기존번호, [4]신규학과, [5]신규반, [6]신규번호
      student_name = values[0];
      prev_major = values[1];
      prev_class = values[2];
      prev_number = values[3];
      next_major = values[4];
      next_class = values[5];
      next_number = values[6];
    }

    if (!next_major || !next_class || !next_number) continue;

    // O(1) 메모리 조회
    let student: any = null;
    if (student_id) {
      student = byStudentId.get(String(student_id).trim()) || null;
    }
    if (!student && prev_major && prev_class && prev_number) {
      student =
        byPrevKey.get(
          `${String(prev_major).trim()}|${String(prev_class).trim()}|${String(prev_number).trim()}`
        ) || null;
    }

    if (!student) {
      errors.push(`${student_name || student_id || '해당'} 학생을 찾을 수 없습니다.`);
      continue;
    }

    const updatePayload: Record<string, any> | null = isFuturePrePromotion
      ? (middle_school !== null && middle_school !== undefined && middle_school.length > 0
          ? { middle_school, updated_at: nowIso }
          : null)
      : {
          major: next_major,
          class_info: next_class,
          student_number: next_number,
          updated_at: nowIso,
          ...(middle_school !== null && middle_school !== undefined && middle_school.length > 0
            ? { middle_school }
            : {}),
        };

    // 사전 진급 시 현재 학년도(baseYear) 기존 반편성 이력이 유실되지 않도록 먼저 보존
    const prevHistory = isFuturePrePromotion
      ? buildAcademicHistoryRecord(
          student.id,
          {
            major: student.major,
            class_info: student.class_info,
            student_number: student.student_number,
            graduation_year: student.graduation_year,
          },
          settings.baseYear,
          teachers
        )
      : null;

    const nextHistory = buildAcademicHistoryRecord(
      student.id,
      {
        major: next_major,
        class_info: next_class,
        student_number: next_number,
        graduation_year: student.graduation_year,
      },
      targetAcademicYear,
      teachers
    );

    pendingUpdates.push({
      id: student.id,
      studentName: student_name || student.id,
      payload: updatePayload,
      prevHistory,
      nextHistory,
    });
  }

  // 2. 학생 정보 병렬 청크 업데이트 (25건씩 동시 처리)
  let successCount = 0;
  const prevAcademicHistories: any[] = [];
  const nextAcademicHistories: any[] = [];
  const UPDATE_BATCH_SIZE = 25;

  for (let i = 0; i < pendingUpdates.length; i += UPDATE_BATCH_SIZE) {
    const batch = pendingUpdates.slice(i, i + UPDATE_BATCH_SIZE);
    const updatesWithPayload = batch.filter((item) => item.payload !== null);
    const results =
      updatesWithPayload.length > 0
        ? await Promise.all(
            updatesWithPayload.map((item) =>
              supabase.from('students').update(item.payload!).eq('id', item.id)
            )
          )
        : [];
    const errorById = new Map<string, string>();
    results.forEach((res, idx) => {
      if (res.error) errorById.set(updatesWithPayload[idx].id, res.error.message);
    });

    batch.forEach((item) => {
      const errMsg = errorById.get(item.id);
      if (!errMsg) {
        successCount++;
        if (item.prevHistory) prevAcademicHistories.push(item.prevHistory);
        if (item.nextHistory) nextAcademicHistories.push(item.nextHistory);
      } else {
        errors.push(`${item.studentName} 업데이트 실패: ${errMsg}`);
      }
    });
  }

  // 3. 학적 이력(student_academic_history) 100건 단위 일괄 Upsert
  const HISTORY_CHUNK_SIZE = 100;
  for (let i = 0; i < prevAcademicHistories.length; i += HISTORY_CHUNK_SIZE) {
    const chunk = prevAcademicHistories.slice(i, i + HISTORY_CHUNK_SIZE);
    const { error: hErr } = await supabase
      .from('student_academic_history')
      .upsert(chunk, { onConflict: 'student_id, academic_year' });
    if (hErr) {
      console.error('기존 학년도 이력 보존 오류:', hErr);
    }
  }
  for (let i = 0; i < nextAcademicHistories.length; i += HISTORY_CHUNK_SIZE) {
    const chunk = nextAcademicHistories.slice(i, i + HISTORY_CHUNK_SIZE);
    const { error: hErr } = await supabase
      .from('student_academic_history')
      .upsert(chunk, { onConflict: 'student_id, academic_year' });
    if (hErr) {
      console.error('학적 이력 일괄 동기화 오류:', hErr);
    }
  }

  revalidateTag('students');
  revalidateTag('student_scores');
  revalidateTag('middle-school-employment');
  revalidateTag('cert-eval');
  try {
    const { clearYearlyRankingsCache } = await import('@/lib/data');
    await clearYearlyRankingsCache();
  } catch (e) {}
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}
  revalidatePath('/class-management');
  revalidatePath('/admin/students');
  revalidatePath('/students');
  revalidatePath('/employment-status');
  revalidatePath('/admission/middle-school-employment');
  revalidatePath('/share/admission/middle-school-employment');
  revalidatePath('/admin/certification');
  
  return { success: true, count: successCount, errors: errors.length > 0 ? errors : null }
}


/**
 * [취업·실습 종합 서식] 엑셀 CSV 업로드 (학번 불필요, 자동 매칭/채번, 출신중/입학성적 포함 지원)
 */
/**
 * [취업·실습 종합 서식] 엑셀 CSV 업로드 (학번 불필요, 자동 매칭/채번, 출신중/입학성적 포함 지원)
 */
export async function uploadStudentsCSV(csvData: string) {
  if ((await getCurrentUserProfile())?.role !== 'admin') return { success: false, count: 0, error: '관리자 권한이 필요합니다.' };
  const supabase = createAdminClient()
  const parsedRows = parseCSVText(csvData);
  if (parsedRows.length <= 1) return { success: false, count: 0, error: '데이터 행이 없습니다.' };

  const headerRow = parsedRows[0].map(h => h.trim());
  const hasMiddleSchoolHeader = headerRow.some(h => h.includes('출신중'));
  const admTypeHeaderIdx = headerRow.findIndex(h => h.includes('전형구분') || h.includes('전형'));
  const msHeaderIdx = headerRow.findIndex(h => h.includes('출신중'));
  const rankHeaderIdx = headerRow.findIndex(h => h.includes('입학성적') || h.includes('석차백분율'));

  const dataRows = parsedRows.slice(1);
  const settings = await getSystemSettings()

  // 1. 졸업연도 집합 추출
  const gradYearsSet = new Set<number>();
  for (const values of dataRows) {
    const rawGy = values[0] ? String(values[0]).replace(/[^0-9]/g, '') : '';
    const gy = rawGy ? parseInt(rawGy, 10) : null;
    if (gy) gradYearsSet.add(gy);
  }
  const gradYears = Array.from(gradYearsSet);
  if (gradYears.length === 0) return { success: false, count: 0, error: 'CSV 파일에서 유효한 졸업연도 데이터를 찾을 수 없습니다.' };

  // 2. 기존 학생 목록 미리 조회 (매칭용 Map 구축)
  const { data: existingStudents } = await supabase
    .from('students')
    .select('id, graduation_year, major, class_info, student_number')
    .in('graduation_year', gradYears);

  const studentMap = new Map<string, string>();
  if (existingStudents) {
    for (const s of existingStudents) {
      if (s.graduation_year && s.major && s.class_info && s.student_number) {
        const key = `${s.graduation_year}_${s.major}_${s.class_info}_${s.student_number}`;
        studentMap.set(key, s.id);
      }
    }
  }

  // 3. 담임교사 목록 미리 조회 (학적 이력 매칭용)
  const { data: teachers } = await supabase
    .from('profiles')
    .select('username, assigned_major, assigned_class, assigned_grade')
    .not('assigned_major', 'is', null);

  const studentPayloads: any[] = [];
  const employmentsPayloads: any[] = [];
  const fieldTrainingPayloads: any[] = [];
  const studentMetaList: any[] = [];

  for (const values of dataRows) {
    const rawGrad = values[0] ? String(values[0]).replace(/[^0-9]/g, '') : '';
    const graduation_year = rawGrad ? parseInt(rawGrad, 10) : null;
    if (!graduation_year) continue;

    const major = values[1] || null;
    const class_info = values[2] || null;
    const student_number = values[3] || null;
    const student_name = values[4] || null;

    const hasAdmissionType = admTypeHeaderIdx !== -1 || values.length >= 32;
    const isExtended = values.length >= 31 || hasMiddleSchoolHeader || hasAdmissionType;
    const offset = hasAdmissionType ? 3 : (isExtended ? 2 : 0);

    let middle_school: string | null = null;
    if (msHeaderIdx !== -1) {
      middle_school = values[msHeaderIdx]?.trim() || null;
    } else if (isExtended) {
      middle_school = values[6]?.trim() || null;
    }

    let admission_rank_percentile: number | null = null;
    const rawPercentile = rankHeaderIdx !== -1 ? values[rankHeaderIdx]?.trim() : (isExtended ? values[7]?.trim() : null);
    if (rawPercentile) {
      const parsed = parseFloat(rawPercentile);
      if (!isNaN(parsed)) admission_rank_percentile = parsed;
    }

    let admission_type: string | null = null;
    if (admTypeHeaderIdx !== -1) {
      admission_type = values[admTypeHeaderIdx]?.trim() || null;
    } else if (hasAdmissionType) {
      admission_type = values[8]?.trim() || null;
    }

    const key = (major && class_info && student_number) ? `${graduation_year}_${major}_${class_info}_${student_number}` : null;
    let studentId = key ? studentMap.get(key) : undefined;
    const isNew = !studentId;

    if (!studentId) {
      studentId = crypto.randomUUID();
      if (key) studentMap.set(key, studentId);
    }

    const certificates = values[20 + offset] ? values[20 + offset].split(';').map(c => c.trim()).filter(Boolean) : [];

    const studentPayload: any = {
      id: studentId,
      graduation_year,
      major,
      class_info,
      student_number,
      student_name,
      phone_number: values[5] || null,
      career_aspiration: values[6 + offset] || null,
      special_notes: values[7 + offset] || null,
      career_course: values[8 + offset] || null,
      military_status: values[9 + offset] || null,
      desired_work_area: values[10 + offset] || null,
      parents_opinion: values[11 + offset] || null,
      shoe_size: values[12 + offset] || null,
      top_size: values[13 + offset] || null,
      personal_remarks: values[14 + offset] || null,
      certificates,
      updated_at: new Date().toISOString()
    };

    if (isNew) {
      studentPayload.student_id = crypto.randomUUID();
    }

    if (middle_school !== null && middle_school !== undefined) {
      studentPayload.middle_school = middle_school;
    }
    if (admission_rank_percentile !== null && admission_rank_percentile !== undefined) {
      studentPayload.admission_rank_percentile = admission_rank_percentile;
    }
    if (admission_type !== null && admission_type !== undefined) {
      studentPayload.admission_type = admission_type;
    }

    studentPayloads.push(studentPayload);
    studentMetaList.push({
      id: studentId,
      graduation_year,
      major,
      class_info,
      student_number
    });

    // 취업 정보 페이로드 (신규 학생이거나, CSV 행에 취업 데이터가 포함된 경우만 반영)
    if (isNew) {
      employmentsPayloads.push({
        id: studentId,
        is_desiring_employment: values[15 + offset] || '예',
        employment_status: values[16 + offset] || null, // 최종진로코스
        business_type: (values[17 + offset] && values[17 + offset] !== '아니오') ? values[17 + offset] : '미취업',  // 취업현황
        company_type: values[18 + offset] || null,
        company: values[19 + offset] || null,
        updated_at: new Date().toISOString()
      });
    } else {
      const empUpdate: any = { id: studentId, updated_at: new Date().toISOString() };
      let hasEmpField = false;
      if (values[15 + offset] !== undefined && values[15 + offset] !== '') {
        empUpdate.is_desiring_employment = values[15 + offset];
        hasEmpField = true;
      }
      if (values[16 + offset] !== undefined && values[16 + offset] !== '') {
        empUpdate.employment_status = values[16 + offset];
        hasEmpField = true;
      }
      if (values[17 + offset] !== undefined && values[17 + offset] !== '' && values[17 + offset] !== '아니오') {
        empUpdate.business_type = values[17 + offset];
        hasEmpField = true;
      }
      if (values[18 + offset] !== undefined && values[18 + offset] !== '') {
        empUpdate.company_type = values[18 + offset];
        hasEmpField = true;
      }
      if (values[19 + offset] !== undefined && values[19 + offset] !== '') {
        empUpdate.company = values[19 + offset];
        hasEmpField = true;
      }
      if (hasEmpField) {
        employmentsPayloads.push(empUpdate);
      }
    }

    // 실습 정보 페이로드
    const trainingCompany = values[21 + offset];
    const startDate = normalizeDate(values[22 + offset]);
    const endDate = normalizeDate(values[23 + offset]);
    if (trainingCompany || startDate || endDate) {
      const isConversion = values[25 + offset] === 'O' || values[25 + offset] === '예' || values[25 + offset] === '채용전환';
      const isReturned = values[27 + offset] === 'O' || values[27 + offset] === '예' || values[27 + offset] === '복교';

      fieldTrainingPayloads.push({
        student_id: studentId,
        training_order: 1,
        company: trainingCompany || values[19 + offset] || '미지정',
        start_date: startDate,
        end_date: endDate,
        stipend_status: values[24 + offset] || 'X',
        hiring_status: isConversion ? '채용전환' : (isReturned ? '복교' : '진행중'),
        conversion_date: normalizeDate(values[26 + offset]),
        return_reason: values[28 + offset] || null,
        updated_at: new Date().toISOString()
      });
    }
  }

  if (studentPayloads.length === 0) return { success: false, count: 0, error: '유효한 학생 데이터가 없습니다.' };

  // 4. Chunk 단위 Bulk Upsert (100개씩)
  const CHUNK_SIZE = 100;
  let successCount = 0;

  for (let i = 0; i < studentPayloads.length; i += CHUNK_SIZE) {
    const chunk = studentPayloads.slice(i, i + CHUNK_SIZE);
    let { error: uError } = await supabase
      .from('students')
      .upsert(chunk, { onConflict: 'id' });

    if (uError && (uError.message.includes('middle_school') || uError.message.includes('admission_rank_percentile') || uError.message.includes('admission_type'))) {
      const sanitizedChunk = chunk.map(p => {
        const copy = { ...p };
        delete copy.middle_school;
        delete copy.admission_rank_percentile;
        delete copy.admission_type;
        return copy;
      });
      const retry = await supabase
        .from('students')
        .upsert(sanitizedChunk, { onConflict: 'id' });
      uError = retry.error;
    }

    if (!uError) {
      successCount += chunk.length;
    } else {
      console.error('students upsert error:', uError);
      return { success: false, count: 0, error: `학생 정보 저장 중 오류: ${uError.message}` };
    }
  }

  // 5. student_employments Bulk Upsert
  for (let i = 0; i < employmentsPayloads.length; i += CHUNK_SIZE) {
    const chunk = employmentsPayloads.slice(i, i + CHUNK_SIZE);
    await supabase.from('student_employments').upsert(chunk, { onConflict: 'id' });
    if (i + CHUNK_SIZE < employmentsPayloads.length) await new Promise(r => setTimeout(r, 40));
  }

  // 6. field_training_records Bulk Upsert
  if (fieldTrainingPayloads.length > 0) {
    for (let i = 0; i < fieldTrainingPayloads.length; i += CHUNK_SIZE) {
      const chunk = fieldTrainingPayloads.slice(i, i + CHUNK_SIZE);
      await supabase.from('field_training_records').upsert(chunk, { onConflict: 'student_id, training_order' });
    }
  }

  // 7. student_academic_history Bulk Upsert
  const academicHistories: any[] = [];
  for (const s of studentMetaList) {
    const history = buildAcademicHistoryRecord(s.id, s, settings.baseYear, teachers || []);
    if (history) academicHistories.push(history);
  }

  if (academicHistories.length > 0) {
    for (let i = 0; i < academicHistories.length; i += CHUNK_SIZE) {
      const chunk = academicHistories.slice(i, i + CHUNK_SIZE);
      await supabase.from('student_academic_history').upsert(chunk, { onConflict: 'student_id, grade' });
    }
  }

  revalidateTag('students');
  revalidateTag('student-accounts');
  revalidateTag('cert-eval');
  revalidatePath('/students');
  revalidatePath('/admin/students');
  revalidatePath('/admin/certification');
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}

  // 감사 로그 기록 (STUDENT_BULK_UPDATE)
  try {
    const { logAuditAction } = await import('@/lib/audit-logger');
    const profile = await getCurrentUserProfile();
    await logAuditAction({
      actor_name: profile?.full_name || profile?.username || '관리자',
      action_type: 'STUDENT_BULK_UPDATE',
      target_name: `[취업데이터 명부 일괄 등록] CSV 일괄 업로드 (${successCount}명 반영)`,
      details: {
        gradYears,
        successCount,
        totalRows: dataRows.length
      }
    });
  } catch (auditErr) {
    console.error('Failed to log audit for uploadStudentsCSV:', auditErr);
  }

  return { success: true, count: successCount };
}

/**
 * [학생 기본 명부 서식] 엑셀 CSV 업로드 (admin/students 전용, 학번 불필요, 출신중/입학성적 지원)
 */
export async function uploadBasicStudentsCSV(csvData: string) {
  if ((await getCurrentUserProfile())?.role !== 'admin') return { success: false, count: 0, error: '관리자 권한이 필요합니다.' };
  const supabase = createAdminClient()
  const parsedRows = parseCSVText(csvData);
  if (parsedRows.length <= 1) return { success: false, count: 0, error: '데이터 행이 없습니다.' };

  const headerRow = parsedRows[0].map(h => h.trim());
  const msHeaderIdx = headerRow.findIndex(h => h.includes('출신중'));
  const rankHeaderIdx = headerRow.findIndex(h => h.includes('입학성적') || h.includes('석차백분율'));
  const admTypeHeaderIdx = headerRow.findIndex(h => h.includes('전형구분') || h.includes('전형'));

  const dataRows = parsedRows.slice(1);
  const settings = await getSystemSettings()

  // 1. 졸업연도 집합 추출
  const gradYearsSet = new Set<number>();
  for (const values of dataRows) {
    const rawGy = values[0] ? String(values[0]).replace(/[^0-9]/g, '') : '';
    const gy = rawGy ? parseInt(rawGy, 10) : null;
    if (gy) gradYearsSet.add(gy);
  }
  const gradYears = Array.from(gradYearsSet);
  if (gradYears.length === 0) return { success: false, count: 0, error: 'CSV 파일에서 유효한 졸업연도 데이터를 찾을 수 없습니다.' };

  // 2. 기존 학생 목록 미리 조회 (매칭용 Map 구축)
  const { data: existingStudents } = await supabase
    .from('students')
    .select('id, graduation_year, major, class_info, student_number')
    .in('graduation_year', gradYears);

  const studentMap = new Map<string, string>();
  if (existingStudents) {
    for (const s of existingStudents) {
      if (s.graduation_year && s.major && s.class_info && s.student_number) {
        const key = `${s.graduation_year}_${s.major}_${s.class_info}_${s.student_number}`;
        studentMap.set(key, s.id);
      }
    }
  }

  // 3. 담임교사 목록 미리 조회 (학적 이력 매칭용)
  const { data: teachers } = await supabase
    .from('profiles')
    .select('username, assigned_major, assigned_class, assigned_grade')
    .not('assigned_major', 'is', null);

  const studentPayloads: any[] = [];
  const employmentsPayloads: any[] = [];
  const studentMetaList: any[] = [];

  for (const values of dataRows) {
    const rawGrad = values[0] ? String(values[0]).replace(/[^0-9]/g, '') : '';
    const graduation_year = rawGrad ? parseInt(rawGrad, 10) : null;
    if (!graduation_year) continue;

    const major = values[1] || null;
    const class_info = values[2] || null;
    const student_number = values[3] || null;
    const student_name = values[4] || null;
    const phone_number = values[5] || null;

    let middle_school: string | null = null;
    if (msHeaderIdx !== -1) {
      middle_school = values[msHeaderIdx]?.trim() || null;
    } else if (values.length >= 7) {
      middle_school = values[6]?.trim() || null;
    }

    let admission_rank_percentile: number | null = null;
    const rawRank = rankHeaderIdx !== -1 ? values[rankHeaderIdx]?.trim() : (values.length >= 8 ? values[7]?.trim() : null);
    if (rawRank) {
      const parsed = parseFloat(rawRank);
      if (!isNaN(parsed)) admission_rank_percentile = parsed;
    }

    let admission_type: string | null = null;
    if (admTypeHeaderIdx !== -1) {
      admission_type = values[admTypeHeaderIdx]?.trim() || null;
    } else if (values.length >= 9) {
      admission_type = values[8]?.trim() || null;
    }

    const key = (major && class_info && student_number) ? `${graduation_year}_${major}_${class_info}_${student_number}` : null;
    let studentId = key ? studentMap.get(key) : undefined;
    const isNew = !studentId;

    if (!studentId) {
      studentId = crypto.randomUUID();
      if (key) studentMap.set(key, studentId);
    }

    const studentPayload: any = {
      id: studentId,
      graduation_year,
      major,
      class_info,
      student_number,
      student_name,
      phone_number,
      updated_at: new Date().toISOString()
    };

    if (isNew) {
      studentPayload.student_id = crypto.randomUUID();
    }

    if (middle_school !== null && middle_school !== undefined) {
      studentPayload.middle_school = middle_school;
    }
    if (admission_rank_percentile !== null && admission_rank_percentile !== undefined) {
      studentPayload.admission_rank_percentile = admission_rank_percentile;
    }
    if (admission_type !== null && admission_type !== undefined) {
      studentPayload.admission_type = admission_type;
    }

    studentPayloads.push(studentPayload);
    studentMetaList.push({
      id: studentId,
      graduation_year,
      major,
      class_info,
      student_number
    });

    // 신규 학생인 경우에만 기본 취업 정보 페이로드 생성 (기존 학생의 취업희망/취업현황 데이터 보존)
    if (isNew) {
      employmentsPayloads.push({
        id: studentId,
        is_desiring_employment: '예',
        business_type: '미취업',
        updated_at: new Date().toISOString()
      });
    }
  }

  if (studentPayloads.length === 0) return { success: false, count: 0, error: '유효한 학생 데이터가 없습니다.' };

  // 4. Chunk 단위 Bulk Upsert (100개씩)
  const CHUNK_SIZE = 100;
  let successCount = 0;

  for (let i = 0; i < studentPayloads.length; i += CHUNK_SIZE) {
    const chunk = studentPayloads.slice(i, i + CHUNK_SIZE);
    let { error: uError } = await supabase
      .from('students')
      .upsert(chunk, { onConflict: 'id' });

    if (uError && (uError.message.includes('middle_school') || uError.message.includes('admission_rank_percentile') || uError.message.includes('admission_type'))) {
      const sanitizedChunk = chunk.map(p => {
        const copy = { ...p };
        delete copy.middle_school;
        delete copy.admission_rank_percentile;
        delete copy.admission_type;
        return copy;
      });
      const retry = await supabase
        .from('students')
        .upsert(sanitizedChunk, { onConflict: 'id' });
      uError = retry.error;
    }

    if (!uError) {
      successCount += chunk.length;
    } else {
      console.error('students upsert error:', uError);
      return { success: false, count: 0, error: `학생 정보 저장 중 오류: ${uError.message}` };
    }
  }

  // 5. student_employments Bulk Upsert
  for (let i = 0; i < employmentsPayloads.length; i += CHUNK_SIZE) {
    const chunk = employmentsPayloads.slice(i, i + CHUNK_SIZE);
    await supabase.from('student_employments').upsert(chunk, { onConflict: 'id' });
    if (i + CHUNK_SIZE < employmentsPayloads.length) await new Promise(r => setTimeout(r, 40));
  }

  // 6. student_academic_history Bulk Upsert
  const academicHistories: any[] = [];
  for (const s of studentMetaList) {
    const history = buildAcademicHistoryRecord(s.id, s, settings.baseYear, teachers || []);
    if (history) academicHistories.push(history);
  }

  if (academicHistories.length > 0) {
    for (let i = 0; i < academicHistories.length; i += CHUNK_SIZE) {
      const chunk = academicHistories.slice(i, i + CHUNK_SIZE);
      await supabase.from('student_academic_history').upsert(chunk, { onConflict: 'student_id, grade' });
    }
  }

  revalidateTag('students');
  revalidateTag('student-accounts');
  revalidateTag('cert-eval');
  revalidatePath('/admin/students');
  revalidatePath('/students');
  revalidatePath('/admin/certification');
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}

  // 감사 로그 기록 (STUDENT_BULK_UPDATE)
  try {
    const { logAuditAction } = await import('@/lib/audit-logger');
    const profile = await getCurrentUserProfile();
    await logAuditAction({
      actor_name: profile?.full_name || profile?.username || '관리자',
      action_type: 'STUDENT_BULK_UPDATE',
      target_name: `[학생 기본 명부 일괄 등록] CSV 일괄 업로드 (${successCount}명 반영)`,
      details: {
        gradYears,
        successCount,
        totalRows: dataRows.length
      }
    });
  } catch (auditErr) {
    console.error('Failed to log audit for uploadBasicStudentsCSV:', auditErr);
  }

  return { success: true, count: successCount };
}



export async function updateStudentField(id: string, field: string, value: any): Promise<{
  success: boolean;
  error?: string;
  employmentHistories?: NormalizedEmploymentHistoryItem[];
  primaryEmployment?: NormalizedEmploymentHistoryItem | null;
}> {
  try {
    const accessError = await authorizeStudentUpdates([{ id, field }]);
    if (accessError) return { success: false, error: accessError };
    const authClient = await createClient();
    const supabase = createAdminClient();
    const settings = await getSystemSettings();

  // employment_status(현재진로코스) 변경은 관리자만 가능
  if (field === 'employment_status') {
    const { data: { user } } = await authClient.auth.getUser();
    if (!user) return { success: false, error: '로그인이 필요합니다.' };
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    if (profile?.role !== 'admin') return { success: false, error: '현재진로코스는 관리자만 변경할 수 있습니다.' };
  }

  // 현장실습/도제OJT 관련 필드 처리
  if (FIELD_TRAINING_EDITABLE_FIELDS.includes(field)) {
    const { data: studentInfo } = await supabase.from('students').select('student_name, student_number, class_info').eq('id', id).single();
    const studentLabel = studentInfo ? `${studentInfo.student_name} (${studentInfo.class_info ? `${studentInfo.class_info}반 ` : ''}${studentInfo.student_number ? `${studentInfo.student_number}번` : ''})` : `학생 (ID: ${id})`;

    const res = await updateStudentFieldTrainingRecord(supabase, id, field, value);
    if (!res.success) return res;

    // 감사 로그 비동기 백그라운드 처리 (대기 시간 0초)
    void (async () => {
      try {
        const { logAuditAction } = await import('@/lib/audit-logger');
        await logAuditAction({
          action_type: 'STUDENT_UPDATE',
          target_name: `${studentLabel} - [${field}]`,
          details: { 
            student_id: id, 
            student_name: studentInfo?.student_name,
            field, 
            new_value: value ?? '(빈값)', 
            old_value: '(실습이력)' 
          }
        });
      } catch (e) {}
    })();

    const { clearAssignedStudentDetailsCache } = await import('@/lib/data');
    await clearAssignedStudentDetailsCache();

    revalidateTag('students');
    revalidateTag('middle-school-employment');
    revalidatePath('/students'); 
    revalidatePath('/admin/students'); 
    revalidatePath('/class-management');
    revalidatePath('/employment-status');
    revalidatePath('/field-training');
    revalidatePath('/admission/middle-school-employment');
    revalidatePath('/share/admission/middle-school-employment');
    revalidatePath('/admin/certification');
    try {
      const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
      await clearCertificationSummaryCache();
    } catch (e) {}
    return { success: true };
  }

  let finalValue = value;
  if (field === 'graduation_year') finalValue = value ? parseInt(value) : null;
  else if (value === '' || value === 'CLEARED' || (Array.isArray(value) && value.length === 0)) finalValue = null;
  const isBasicField = BASIC_INFO_FIELDS.includes(field);
  const targetTable = isBasicField ? 'students' : 'student_employments';

  // 변경 전 기존 값 및 학생 정보 조회
  const [{ data: oldRecord }, { data: studentInfo }] = await Promise.all([
    supabase.from(targetTable).select(field).eq('id', id).single(),
    supabase.from('students').select('student_name, student_number, class_info').eq('id', id).single()
  ]);

  const oldValue = oldRecord ? (oldRecord as any)[field] : null;
  const studentLabel = studentInfo ? `${studentInfo.student_name} (${studentInfo.class_info ? `${studentInfo.class_info}반 ` : ''}${studentInfo.student_number ? `${studentInfo.student_number}번` : ''})` : `학생 (ID: ${id})`;

  let syncRecords: NormalizedEmploymentHistoryItem[] | undefined = undefined;
  let syncPrimary: NormalizedEmploymentHistoryItem | null | undefined = undefined;

  if (!isBasicField && (field === 'company' || field === 'company_type' || field === 'business_type')) {
    const syncRes = await syncSingleEmploymentFieldToHistory(supabase, id, field, finalValue);
    if (!syncRes.success) {
      return { success: false, error: syncRes.error || '취업 이력 동기화에 실패했습니다.' };
    }
    syncRecords = syncRes.records;
    syncPrimary = syncRes.primary;
  } else {
    const payload = { [field]: finalValue, updated_at: new Date().toISOString() };
    const query = isBasicField
      ? supabase.from(targetTable).update(payload).eq('id', id)
      : supabase.from(targetTable).upsert({ id, ...payload }, { onConflict: 'id' });
    const { data: saved, error } = await query.select('id').maybeSingle();
    if (error || !saved) return { success: false, error: error?.message || '저장 권한이 없거나 학생을 찾을 수 없습니다.' };
  }
  
  if (['major', 'class_info', 'student_number', 'graduation_year'].includes(field)) {
    const { data: student } = await supabase.from('students').select('*').eq('id', id).single();
    if (student) {
      try {
        await syncAcademicHistory(supabase, id, student, settings.baseYear);
      } catch (histErr: any) {
        console.error('학적 이력 동기화 오류 (학생 정보는 정상 저장됨):', histErr);
      }
    }
  }

  // 휴대폰 번호 변경 시 커스텀 비밀번호 미설정 학생의 비밀번호 자동 동기화
  if (field === 'phone_number') {
    const { syncStudentPhonePassword } = await import('@/lib/student-accounts');
    await syncStudentPhonePassword(id, finalValue);
  }

  // 감사 로그 비동기 백그라운드 처리 (대기 시간 0초)
  void (async () => {
    try {
      const { logAuditAction } = await import('@/lib/audit-logger');
      await logAuditAction({
        action_type: 'STUDENT_UPDATE',
        target_name: `${studentLabel} - [${field}]`,
        details: { 
          student_id: id, 
          student_name: studentInfo?.student_name,
          field, 
          old_value: oldValue ?? '(빈값)', 
          new_value: finalValue ?? '(빈값)' 
        }
      });
    } catch (logErr) {
      console.error('Failed to log student update action:', logErr);
    }
  })();

  // 학반 관리 인메모리 캐시 무효화
  const { clearAssignedStudentDetailsCache } = await import('@/lib/data');
  await clearAssignedStudentDetailsCache();

  revalidateTag('students');
  revalidateTag('middle-school-employment');
  revalidateTag('student-accounts');
  revalidatePath('/students');
  revalidatePath('/admin/students');
  revalidatePath('/class-management');
  revalidatePath('/employment-status');
  revalidatePath('/dashboard');
  revalidatePath('/field-training');
  revalidatePath('/admission/middle-school-employment');
  revalidatePath('/share/admission/middle-school-employment');
  revalidatePath('/admin/certification');
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}
  return {
    success: true,
    employmentHistories: syncRecords,
    primaryEmployment: syncPrimary,
  };
} catch (err: any) {
  console.error('updateStudentField 서버 처리 에러:', err);
  return { success: false, error: err?.message || '학생 정보 저장 중 서버 오류가 발생했습니다.' };
}
}


/**
 * 노동인권교육 이수 상태 전용 초고속 변경 액션 (0.1초 미만 응답)
 */
export async function updateLaborEducationStatus(id: string, status: string) {
  const accessError = await authorizeStudentUpdates([{ id, field: 'labor_education_status' }]);
  if (accessError) return { success: false, error: accessError };
  const supabase = await createClient();
  const { error } = await supabase
    .from('students')
    .update({ 
      labor_education_status: status, 
      updated_at: new Date().toISOString() 
    })
    .eq('id', id);

  if (error) return { success: false, error: error.message };

  // 비동기 감사로그
  void (async () => {
    try {
      const { logAuditAction } = await import('@/lib/audit-logger');
      await logAuditAction({
        action_type: 'STUDENT_UPDATE',
        target_name: `노동인권교육 [${status}] 변경`,
        details: { student_id: id, field: 'labor_education_status', new_value: status }
      });
    } catch (e) {}
  })();

  revalidateTag('students');
  return { success: true };
}


export async function bulkUpdateStudentData(updates: { id: string, field: string, value: any }[]) {
  const accessError = await authorizeStudentUpdates(updates);
  if (accessError) return { success: false, savedCount: 0, error: accessError };
  try {
    // Reuse single-edit synchronization (history, phone accounts, training and audit).
    return await saveInOrder(updates, update => updateStudentField(update.id, update.field, update.value));
  } finally {
    // A failed request may already have written some rows.
    revalidateTag('students');
    revalidateTag('middle-school-employment');
    revalidatePath('/', 'layout');
  }
}

export async function createStudent(data: { graduation_year: number, major: string, class_info: string, student_number: string, student_name: string, middle_school?: string, admission_type?: string }) {
  if ((await getCurrentUserProfile())?.role !== 'admin') return { success: false, count: 0, error: '관리자 권한이 필요합니다.' };
  const supabase = await createClient(); 
  const settings = await getSystemSettings();

  const insertPayload: Record<string, any> = {
    ...data,
    student_id: crypto.randomUUID(),
  };
  if (data.middle_school !== undefined) {
    insertPayload.middle_school = data.middle_school?.trim() || null;
  }
  if (data.admission_type !== undefined) {
    insertPayload.admission_type = data.admission_type?.trim() || null;
  }

  const { data: newStudent, error } = await supabase
    .from('students')
    .insert([insertPayload])
    .select('id, graduation_year, major, class_info, student_number, middle_school, admission_type')
    .single();

  if (error || !newStudent) return { error: error?.message || '학생 등록에 실패했습니다.' };

  await supabase.from('student_employments').insert([{ id: newStudent.id, is_desiring_employment: '예', business_type: '미취업' }]);
  await syncAcademicHistory(supabase, newStudent.id, newStudent, settings.baseYear);
  
  revalidateTag('students');
  revalidateTag('middle-school-employment');
  revalidateTag('student-accounts');
  revalidatePath('/admin/students'); 
  revalidatePath('/students'); 
  revalidatePath('/class-management');
  revalidatePath('/employment-status');
  revalidatePath('/labor-education');
  revalidatePath('/dashboard');
  revalidatePath('/admission/middle-school-employment');
  revalidatePath('/share/admission/middle-school-employment');
  return { success: true }
}


export async function deleteStudents(ids: string[]) {
  if ((await getCurrentUserProfile())?.role !== 'admin') return { success: false, count: 0, error: '관리자 권한이 필요합니다.' };
  const supabase = await createClient()
  await supabase.from('student_employments').delete().in('id', ids)
  const { error } = await supabase.from('students').delete().in('id', ids)
  if (error) return { error: error.message }

  const { clearAssignedStudentDetailsCache } = await import('@/lib/data');
  await clearAssignedStudentDetailsCache();

  revalidateTag('students');
  revalidateTag('middle-school-employment');
  revalidateTag('student-accounts');
  revalidatePath('/admin/students'); 
  revalidatePath('/students'); 
  revalidatePath('/class-management');
  revalidatePath('/employment-status');
  revalidatePath('/labor-education');
  revalidatePath('/dashboard');
  revalidatePath('/admission/middle-school-employment');
  revalidatePath('/share/admission/middle-school-employment');
  return { success: true }
}

import { getCurrentUserProfile } from '@/lib/data'

export async function upsertFieldTrainingRecord(record: any) {
  const profile = await getCurrentUserProfile()
  if (profile?.role !== 'admin') {
    return { error: '현장실습 이력 입력 및 수정은 관리자 권한이 필요합니다.' }
  }

  const supabase = await createClient(); const { id, ...data } = record
  
  // DB Check Constraint ('진행중', '채용전환', '복교') 호환 보장
  let dbHiringStatus = data.hiring_status;
  if (dbHiringStatus === '현장실습' || !dbHiringStatus) {
    dbHiringStatus = '진행중';
  }

  const sanitized = { 
    ...data, 
    hiring_status: dbHiringStatus,
    start_date: data.start_date || null, 
    end_date: data.end_date || null, 
    conversion_date: dbHiringStatus === '채용전환' ? (data.conversion_date || null) : null,
    return_reason: dbHiringStatus === '복교' ? (data.return_reason || null) : null
  }
  const { data: upserted, error } = await supabase.from('field_training_records').upsert({ ...(id ? { id } : {}), ...sanitized, updated_at: new Date().toISOString() }).select().single()
  if (error) return { error: error.message }
  if (dbHiringStatus === '채용전환' && data.company) {
    await syncSingleEmploymentFieldToHistory(supabase, data.student_id, 'company', data.company)
  }
  revalidateTag('students');
  revalidatePath('/field-training');
  revalidatePath('/employment-status');
  revalidatePath('/admin/certification');
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}
  return { success: true, data: upserted }
}

export async function deleteFieldTrainingRecord(id: string) {
  const profile = await getCurrentUserProfile()
  if (profile?.role !== 'admin') {
    return { error: '현장실습 이력 삭제는 관리자 권한이 필요합니다.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.from('field_training_records').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidateTag('students');
  revalidatePath('/field-training');
  revalidatePath('/employment-status');
  revalidatePath('/admin/certification');
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}
  return { success: true };
}

/**
 * 특정 학생의 최신 실습 이력 전체 목록을 직접 DB에서 조회합니다.
 */
export async function getStudentFieldTrainings(studentId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('field_training_records')
    .select('*')
    .eq('student_id', studentId)
    .order('training_order', { ascending: false });

  if (error) {
    console.error('Failed to fetch student field trainings:', error);
    return [];
  }
  return data || [];
}

export type EmploymentHistoryItem = NormalizedEmploymentHistoryItem;

/**
 * 특정 학생의 다중 취업 이력 목록을 조회합니다.
 */
export async function getStudentEmploymentHistory(studentId: string): Promise<EmploymentHistoryItem[]> {
  const supabase = createAdminClient();
  return await fetchStudentEmploymentHistories(supabase, studentId);
}

/**
 * 특정 학생의 다중 취업 이력을 저장하고 통계 및 중학교별 취업현황에 연동합니다.
 */
export async function saveStudentEmploymentHistory(
  studentId: string, 
  records: EmploymentHistoryItem[]
) {
  const profile = await getCurrentUserProfile();
  if (profile?.role !== 'admin') {
    return { success: false, error: '취업 이력 관리는 관리자 권한이 필요합니다.' };
  }

  const supabase = createAdminClient();
  const replaceResult = await replaceStudentEmploymentHistories(supabase, studentId, records);

  if (!replaceResult.success) {
    console.error('Failed to save student employment history:', replaceResult.error);
    return { success: false, error: replaceResult.error || '취업 이력 저장에 실패했습니다.' };
  }

  const validRecords = replaceResult.records;
  const primaryRecord = replaceResult.primary;

  // 감사 로그 기록 (비동기)
  void (async () => {
    try {
      const { logAuditAction } = await import('@/lib/audit-logger');
      const { data: st } = await supabase.from('students').select('student_name').eq('id', studentId).single();
      await logAuditAction({
        actor_name: profile.full_name || profile.username,
        action_type: 'STUDENT_UPDATE',
        target_name: `${st?.student_name || '학생'} - [취업 다중이력 설정]`,
        details: { student_id: studentId, recordCount: validRecords.length, records: validRecords }
      });
    } catch (e) {}
  })();

  revalidateTag('students');
  revalidateTag('middle-school-employment');
  revalidatePath('/students');
  revalidatePath('/admission/middle-school-employment');
  revalidatePath('/share/admission/middle-school-employment');
  revalidatePath('/employment-status');
  revalidatePath('/admin/certification');
  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}

  return { 
    success: true, 
    data: {
      records: validRecords,
      primary: primaryRecord
    }
  };
}

/**
 * 특정 학생의 취업 이력을 전체 삭제(초기화)합니다.
 */
export async function deleteStudentEmploymentHistory(studentId: string) {
  return await saveStudentEmploymentHistory(studentId, []);
}

/**
 * 등록된 기업 마스터 목록(회사명, 기업구분 등)을 조회합니다.
 */
export async function getMasterCompaniesList() {
  const { getCachedRegisteredCompanies } = await import('@/lib/data');
  return await getCachedRegisteredCompanies();
}

/**
 * [복구] 특정 학생의 모든 성적 데이터를 가져옵니다.
 */
export async function getStudentScoresById(studentId: string) {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from('student_scores')
    .select('*')
    .eq('student_id', studentId)
    .order('academic_year', { ascending: false })
    .order('grade', { ascending: false })
    .order('semester', { ascending: false });

  if (error) {
    console.error('Error fetching student scores:', error);
    return [];
  }
  return data;
}

/**
 * [복구] 특정 학생의 석차 요약 정보를 계산합니다.
 */
export async function getStudentRankSummary(studentId: string, graduationYear: number) {
  // 1. 해당 졸업연도 전체 요약 정보 활용 (lib/data.ts 함수 호출)
  const { getYearlyRankingsSummary } = await import('@/lib/data');
  const rankings = await getYearlyRankingsSummary(graduationYear);
  
  return rankings[studentId] || null;
}

/**
 * 학생 CSV 데이터 미리보기 및 매칭 상태 검사
 */
export async function previewStudentCSV(csvData: string) {
  const supabase = createAdminClient()
  const parsedRows = parseCSVText(csvData);
  if (parsedRows.length <= 1) return { success: false, error: '데이터 행이 없습니다.' };

  const headerRow = parsedRows[0].map(h => h.trim());
  const msHeaderIdx = headerRow.findIndex(h => h.includes('출신중'));
  const rankHeaderIdx = headerRow.findIndex(h => h.includes('입학성적') || h.includes('석차백분율'));
  const admTypeHeaderIdx = headerRow.findIndex(h => h.includes('전형구분') || h.includes('전형'));
  const hasMiddleSchoolHeader = headerRow.some(h => h.includes('출신중'));

  const dataRows = parsedRows.slice(1);

  // 1. 졸업연도 집합 추출
  const gradYearsSet = new Set<number>();
  for (const values of dataRows) {
    const rawGy = values[0] ? String(values[0]).replace(/[^0-9]/g, '') : '';
    const gy = rawGy ? parseInt(rawGy, 10) : null;
    if (gy) gradYearsSet.add(gy);
  }
  const gradYears = Array.from(gradYearsSet);
  if (gradYears.length === 0) return { success: false, error: '유효한 졸업연도 데이터가 없습니다.' };

  // 2. 기존 학생 목록 미리 조회
  const { data: existingStudents } = await supabase
    .from('students')
    .select('id, graduation_year, major, class_info, student_number')
    .in('graduation_year', gradYears);

  const studentMap = new Map<string, string>();
  if (existingStudents) {
    for (const s of existingStudents) {
      if (s.graduation_year && s.major && s.class_info && s.student_number) {
        const key = `${s.graduation_year}_${s.major}_${s.class_info}_${s.student_number}`;
        studentMap.set(key, s.id);
      }
    }
  }

  let newCount = 0;
  let updateCount = 0;
  const rows: Array<{
    status: 'new' | 'update';
    graduationYear: number;
    major: string;
    classInfo: string;
    studentNumber: string;
    name: string;
    phone: string;
    middleSchool?: string;
    admissionRank?: number;
    admissionType?: string;
  }> = [];

  for (const values of dataRows) {
    const rawGrad = values[0] ? String(values[0]).replace(/[^0-9]/g, '') : '';
    const graduation_year = rawGrad ? parseInt(rawGrad, 10) : null;
    if (!graduation_year) continue;

    const major = values[1] || '';
    const class_info = values[2] || '';
    const student_number = values[3] || '';
    const student_name = values[4] || '';
    const phone_number = values[5] || '';

    const hasAdmissionType = admTypeHeaderIdx !== -1 || values.length >= 32;
    const isExtended = values.length >= 31 || hasMiddleSchoolHeader || hasAdmissionType;
    let middle_school: string | undefined = undefined;
    let admission_rank_percentile: number | undefined = undefined;
    let admission_type: string | undefined = undefined;

    if (msHeaderIdx !== -1) {
      middle_school = values[msHeaderIdx]?.trim() || undefined;
    } else if (isExtended && values[6]) {
      middle_school = values[6]?.trim() || undefined;
    } else if (values.length >= 7 && !isExtended) {
      middle_school = values[6]?.trim() || undefined;
    }

    const rawRank = rankHeaderIdx !== -1 ? values[rankHeaderIdx]?.trim() : (isExtended ? values[7]?.trim() : (values.length >= 8 ? values[7]?.trim() : undefined));
    if (rawRank) {
      const parsed = parseFloat(rawRank);
      if (!isNaN(parsed)) admission_rank_percentile = parsed;
    }

    if (admTypeHeaderIdx !== -1) {
      admission_type = values[admTypeHeaderIdx]?.trim() || undefined;
    } else if (hasAdmissionType && values[8]) {
      admission_type = values[8]?.trim() || undefined;
    } else if (values.length >= 9 && values[8]) {
      admission_type = values[8]?.trim() || undefined;
    }

    const key = (major && class_info && student_number) ? `${graduation_year}_${major}_${class_info}_${student_number}` : null;
    const exists = key ? studentMap.has(key) : false;

    if (exists) {
      updateCount++;
    } else {
      newCount++;
      if (key) studentMap.set(key, 'temp-new-id');
    }

    rows.push({
      status: exists ? 'update' : 'new',
      graduationYear: graduation_year,
      major,
      classInfo: class_info,
      studentNumber: student_number,
      name: student_name,
      phone: phone_number,
      middleSchool: middle_school,
      admissionRank: admission_rank_percentile,
      admissionType: admission_type
    });
  }

  return {
    success: true,
    totalCount: rows.length,
    newCount,
    updateCount,
    rows
  };
}
