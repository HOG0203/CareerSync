'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getCurrentUserProfile } from '@/lib/data'
import { matchStudent5Steps } from '@/lib/student-matcher'

export type ParsedGradeData = {
  studentId?: string; // 클라이언트에서 확정된 UUID
  studentName: string;
  studentNumber: string;
  subject: string;
  score: number | null;
  averageScore: number | null;
  standardDeviation: number | null;
  semester: number;
  gradeObtained: number;
  credits: number | null;
  achievement: string | null;
  rankGrade: string | null;
  major?: string;
  classInfo?: string;
  currentGrade: number;
}

/**
 * 이름/번호/학과/반을 기반으로 DB에서 실제 UUID(student_id)를 정확히 추출
 */
export async function matchStudents(
  studentKeys: { name: string; number: string; major?: string; classInfo?: string; currentGrade: number }[], 
  academicYear?: number
) {
  const supabase = await createClient()
  const resolvedYear = academicYear ?? (await (await import('@/app/(dashboard)/admin/settings/actions')).getSystemSettings()).baseYear;
  const matchMap: Record<string, { id: string; major: string; classInfo: string }> = {};
  const allGradeStudents: { id: string; name: string; number: string; major: string; classInfo: string; currentGrade: number }[] = [];

  // 학년별로 키 그룹화하여 Supabase 쿼리 최소화 및 분기 처리
  const keysByGrade: Record<number, typeof studentKeys> = {};
  studentKeys.forEach(key => {
    if (!keysByGrade[key.currentGrade]) {
      keysByGrade[key.currentGrade] = [];
    }
    keysByGrade[key.currentGrade].push(key);
  });

  for (const gradeStr of Object.keys(keysByGrade)) {
    const currentGrade = parseInt(gradeStr);
    const gradYear = resolvedYear + (4 - currentGrade);

    // 해당 학년 전체 학생 명단 확보
    const { data: allStudents, error } = await supabase
      .from('students')
      .select('id, student_name, student_number, major, class_info, graduation_year')
      .eq('graduation_year', gradYear)
      .order('major', { ascending: true })
      .order('class_info', { ascending: true })
      .order('student_number', { ascending: true });

    if (error || !allStudents) continue;

    allStudents.forEach(s => {
      allGradeStudents.push({
        id: s.id,
        name: s.student_name,
        number: s.student_number,
        major: s.major,
        classInfo: s.class_info,
        currentGrade
      });
    });

    keysByGrade[currentGrade].forEach(key => {
      const targetName = key.name.trim();

      // 통합 5단 정밀 매칭 엔진 호출 (1:1 완전 일치 검증)
      const matchRes = matchStudent5Steps(
        {
          grade: currentGrade,
          major: key.major || null,
          classInfo: key.classInfo || null,
          studentNumber: key.number || null,
          studentName: targetName
        },
        allStudents as any[],
        resolvedYear
      );

      const matched = matchRes.status === 'matched' ? matchRes.matchedStudent : null;

      if (matched) {
        // 학과_반_번호_이름 조합 키로 UUID 정보 전달
        const mapKey = `${key.major || ''}_${key.classInfo || ''}_${key.number}_${targetName}`;
        const rawClassStr = String(matched.class_info || '');
        matchMap[mapKey] = {
          id: matched.id,
          major: matched.major || '미지정',
          classInfo: rawClassStr ? (rawClassStr.endsWith('반') ? rawClassStr : `${rawClassStr}반`) : '미지정'
        };
      }
    });
  }

  return { success: true, matchMap, gradeStudents: allGradeStudents };
}

/**
 * 전달받은 UUID(studentId)에 성적 데이터를 1:1로 저장
 */
export async function uploadStudentScores(
  data: ParsedGradeData[], 
  academicYear: number
): Promise<{
  success: boolean;
  error?: string;
  count?: number;
  recordCount?: number;
  skippedCount?: number;
  skippedStudents?: string[];
  results?: { total: number; success: number; failed: number; notMatched: string[] };
}> {
  const profile = await getCurrentUserProfile()
  if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) {
    return { success: false, error: '성적 업로드 권한이 없습니다.' }
  }

  const supabase = await createClient()

  const results = { total: data.length, success: 0, failed: 0, notMatched: [] as string[] };
  const scoresToInsert = [];
  const deleteTargets = new Set<string>();

  for (const item of data) {
    // [보안] UUID가 없는 데이터는 절대로 저장하지 않음 (오매칭 방지)
    if (!item.studentId) {
      const classStr = item.classInfo ? `${item.classInfo}반 ` : '';
      const numStr = item.studentNumber ? `${item.studentNumber}번` : '';
      const gradeStr = item.currentGrade ? `${item.currentGrade}학년 ` : '';
      const failKey = `${item.studentName} (${gradeStr}${classStr}${numStr} - 학생 명부 미매칭)`.trim();
      if (!results.notMatched.includes(failKey)) results.notMatched.push(failKey);
      results.failed++;
      continue;
    }

    // [보안] 점수(원점수)도 없고 성취도(A~E, P)도 없는 완전 빈칸/미이수 데이터만 건너뜀
    // (체육/음악 등 성취도만 부여되는 예체능 과목은 점수가 null이어도 성취도가 있으면 정상 저장)
    const hasScore = item.score !== null && item.score !== undefined && String(item.score).trim() !== '' && !isNaN(Number(item.score));
    const hasAchievement = item.achievement !== null && item.achievement !== undefined && String(item.achievement).trim() !== '';

    if (!hasScore && !hasAchievement) {
      continue;
    }

    // 실제 발생 연도 계산 (개별 학생의 업로드 시점 학년 item.currentGrade 기준 적용)
    const actualYear = academicYear - (item.currentGrade - item.gradeObtained);
    // 현재 업로드 대상 학생의 특정 학기 데이터만 정밀 삭제 타겟팅
    deleteTargets.add(`${item.studentId}_${actualYear}_${item.gradeObtained}_${item.semester}`);

    scoresToInsert.push({
      student_id: item.studentId,
      academic_year: actualYear,
      grade: item.gradeObtained,
      semester: item.semester,
      subject: item.subject.trim(),
      score: item.score,
      average_score: item.averageScore,
      standard_deviation: item.standardDeviation,
      credits: item.credits,
      achievement: item.achievement,
      rank_grade: item.rankGrade
    });
  }

  if (scoresToInsert.length === 0 && results.notMatched.length === 0) {
    return { success: false, error: "저장할 유효한 성적 데이터가 없습니다." };
  }

  if (scoresToInsert.length === 0 && results.notMatched.length > 0) {
    return {
      success: true,
      count: 0,
      recordCount: 0,
      skippedCount: results.notMatched.length,
      skippedStudents: results.notMatched,
      results
    };
  }

  if (scoresToInsert.length > 0) {
    // 1. 타겟팅된 UUID/학기 데이터 삭제
    for (const target of Array.from(deleteTargets)) {
      const [sid, y, g, sem] = target.split('_');
      await supabase
        .from('student_scores')
        .delete()
        .eq('student_id', sid)
        .eq('academic_year', parseInt(y))
        .eq('grade', parseInt(g))
        .eq('semester', parseInt(sem));
    }

    // 2. 새로운 데이터 삽입 (최종 중복 방지)
    const finalScores: any[] = [];
    const seen = new Set<string>();
    for (let i = scoresToInsert.length - 1; i >= 0; i--) {
      const s = scoresToInsert[i];
      const key = `${s.student_id}_${s.academic_year}_${s.grade}_${s.semester}_${s.subject}`;
      if (!seen.has(key)) {
        finalScores.unshift(s);
        seen.add(key);
      }
    }

    // [디스크 I/O 최적화] 500건 단위 청크 및 미세 지연(50ms) 적용하여 순간 쓰기 버짓 소진 방지
    const BATCH_SIZE = 500;
    for (let i = 0; i < finalScores.length; i += BATCH_SIZE) {
      const chunk = finalScores.slice(i, i + BATCH_SIZE);
      const { error: insertError } = await supabase.from('student_scores').insert(chunk);
      if (insertError) return { success: false, error: `성적 저장 실패: ${insertError.message}` };
      if (i + BATCH_SIZE < finalScores.length) {
        await new Promise(res => setTimeout(res, 50));
      }
    }
    results.success = finalScores.length;

    // 감사 로그 기록 (STUDENT_BULK_UPDATE)
    try {
      const uniqueStudentCount = new Set(finalScores.map(s => s.student_id)).size;
      const { logAuditAction } = await import('@/lib/audit-logger');
      await logAuditAction({
        action_type: 'STUDENT_BULK_UPDATE',
        target_name: `[성적 일괄 등록] ${academicYear}학년도 성적 (${uniqueStudentCount}명 / ${finalScores.length}건 반영${results.notMatched.length > 0 ? `, ${results.notMatched.length}명 미매칭 보류` : ''})`,
        details: {
          academicYear,
          totalRecords: finalScores.length,
          uniqueStudents: uniqueStudentCount,
          targetSemesterCount: deleteTargets.size,
          skippedCount: results.notMatched.length,
          skippedStudents: results.notMatched,
          failedRecords: results.failed
        }
      });
    } catch (auditErr) {
      console.error('Failed to log audit for uploadStudentScores:', auditErr);
    }
  }

  const { revalidateTag } = await import('next/cache');
  const { clearYearlyRankingsCache } = await import('@/lib/data');
  revalidateTag('student_scores');
  revalidateTag('students');
  revalidateTag('rankings-2027');
  revalidateTag('rankings-2028');
  revalidateTag('rankings-2029');
  clearYearlyRankingsCache();

  revalidatePath('/admin/grades');
  revalidatePath('/admin/certification/grades');
  revalidatePath('/employment-status');
  revalidatePath('/class-management');
  return { 
    success: true, 
    results,
    count: deleteTargets.size,
    recordCount: results.success,
    skippedCount: results.notMatched.length,
    skippedStudents: results.notMatched
  };
}

export async function getAchievementScores(): Promise<Record<string, number>> {
  const supabase = await createClient()
  try {
    const { data, error } = await supabase.from('system_settings').select('value').eq('key', 'achievement_scores').single();
    if (error) throw error;
    return data.value as Record<string, number>;
  } catch (error) {
    return { "A": 5, "B": 4, "C": 3, "D": 2, "E": 1 };
  }
}

export async function updateAchievementScores(scores: Record<string, number>) {
  const profile = await getCurrentUserProfile()
  if (!profile || profile.role !== 'admin') {
    return { error: '관리자만 성취도 배점을 변경할 수 있습니다.' }
  }

  const supabase = await createClient()
  try {
    const { error } = await supabase.from('system_settings').upsert({ 
      key: 'achievement_scores', value: scores, updated_at: new Date().toISOString()
    });
    if (error) throw error;
    const { revalidateTag } = await import('next/cache');
    const { clearYearlyRankingsCache } = await import('@/lib/data');
    revalidateTag('settings');
    revalidateTag('achievement-scores');
    revalidateTag('student_scores');
    clearYearlyRankingsCache();
    revalidatePath('/admin/certification/grades');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteAllStudentScores() {
  const profile = await getCurrentUserProfile()
  if (!profile || profile.role !== 'admin') {
    return { error: '관리자만 성적을 일괄 초기화할 수 있습니다.' }
  }

  const supabase = await createClient()
  try {
    const { error } = await supabase.from('student_scores').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) throw error;
    const { revalidateTag } = await import('next/cache');
    const { clearYearlyRankingsCache } = await import('@/lib/data');
    revalidateTag('student_scores');
    revalidateTag('students');
    clearYearlyRankingsCache();
    revalidatePath('/admin/grades');
    revalidatePath('/admin/certification/grades');
    revalidatePath('/employment-status');
    revalidatePath('/class-management');

    // 감사 로그 기록 (STUDENT_BULK_UPDATE)
    try {
      const { logAuditAction } = await import('@/lib/audit-logger');
      await logAuditAction({
        action_type: 'STUDENT_BULK_UPDATE',
        target_name: '[성적 전체 초기화] 전교생 성적 데이터 일괄 삭제',
        details: { action: 'deleteAllStudentScores' }
      });
    } catch (auditErr) {
      console.error('Failed to log audit for deleteAllStudentScores:', auditErr);
    }

    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

/**
 * 재업로드 없이 기존 DB의 예체능(체육·음악·미술) 과목 성취도를 3단계(>=80 A, >=60 B, <60 C)로 일괄 보정
 * (공식 석차등급이 기입된 세로형 NEIS 데이터는 건드리지 않고 rank_grade가 없는 일람표 성적만 보정)
 */
export async function recalculateArtsPeAchievementsAction(): Promise<{
  success: boolean;
  updatedCount?: number;
  scannedCount?: number;
  error?: string;
}> {
  const profile = await getCurrentUserProfile();
  if (!profile || profile.role !== 'admin') {
    return { success: false, error: '관리자만 예체능 성취도를 재계산할 수 있습니다.' };
  }

  const supabase = await createClient();
  const isArtsPeSubject = (name: string) =>
    /체육|스포츠|운동과\s*건강|음악|미술/.test(String(name || '').replace(/\s+/g, ' ').trim());

  try {
    const allRows: any[] = [];
    const PAGE_SIZE = 1000;
    let from = 0;

    while (true) {
      const { data, error } = await supabase
        .from('student_scores')
        .select('id, subject, score, achievement, rank_grade')
        .not('score', 'is', null)
        .is('rank_grade', null)
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        return { success: false, error: `성적 조회 실패: ${error.message}` };
      }
      if (!data || data.length === 0) break;
      allRows.push(...data);
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    const updates: { id: string; achievement: string }[] = [];
    for (const row of allRows) {
      if (!isArtsPeSubject(row.subject)) continue;
      const numericScore = Number(row.score);
      if (Number.isNaN(numericScore)) continue;

      const expected = numericScore >= 80 ? 'A' : numericScore >= 60 ? 'B' : 'C';
      if ((row.achievement || '').trim() !== expected) {
        updates.push({ id: row.id, achievement: expected });
      }
    }

    const BATCH_SIZE = 25;
    for (let i = 0; i < updates.length; i += BATCH_SIZE) {
      const batch = updates.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        batch.map((item) =>
          supabase
            .from('student_scores')
            .update({ achievement: item.achievement })
            .eq('id', item.id)
        )
      );
      const failed = results.find((r) => r.error)?.error;
      if (failed) {
        return { success: false, error: `성취도 보정 중 오류: ${failed.message}` };
      }
    }

    const { revalidateTag } = await import('next/cache');
    const { clearYearlyRankingsCache } = await import('@/lib/data');
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');

    revalidateTag('student_scores');
    revalidateTag('cert-eval');
    clearYearlyRankingsCache();
    await clearCertificationSummaryCache();
    revalidatePath('/admin/grades');
    revalidatePath('/admin/certification/grades');
    revalidatePath('/admin/certification');

    return {
      success: true,
      updatedCount: updates.length,
      scannedCount: allRows.length,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || '재계산 중 오류가 발생했습니다.' };
  }
}
